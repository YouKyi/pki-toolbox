/**
 * PKCS#12 integrity verdict and work-factor bounds: "MAC verified" only when
 * the password MAC actually ran and passed, signed (public-key integrity)
 * containers refused by name, and iteration counts checked before any key
 * derivation runs on them.
 */
import { describe, it, expect } from 'vitest';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import '@abraham/reflection';
import { X509CertificateGenerator } from '@peculiar/x509';
import { decodePkcs12, MAX_PKCS12_ITERATIONS } from '#lib/pki/pkcs12.js';
import { bytesToBase64, pemToDer } from '#lib/pki/pem.js';
import { ensurePkijsEngine, passwordBytes, toArrayBuffer } from '#lib/pki/engine.js';
import { TEST_PKCS12, TEST_PKCS12_PASSWORD } from '../fixtures/certs';

const OID_DATA = '1.2.840.113549.1.7.1';
const OID_CERT_BAG = '1.2.840.113549.1.12.10.1.3';
const SHA256 = '2.16.840.1.101.3.4.2.1';
const PASSWORD = 'pw-A';
const INCORRECT = 'Incorrect password, or invalid PKCS#12 file integrity.';

ensurePkijsEngine();

const encode = (pfx: pkijs.PFX) => bytesToBase64(new Uint8Array(pfx.toSchema().toBER()));
const reparse = (b64: string) => pkijs.PFX.fromBER(toArrayBuffer(pemToDer(b64)));

/** An authenticated safe holding the sample's certificate bags, unencrypted. */
async function authenticatedSafe(): Promise<pkijs.AuthenticatedSafe> {
	const sample = reparse(TEST_PKCS12);
	await sample.parseInternalValues({ password: passwordBytes(TEST_PKCS12_PASSWORD) });
	const source = sample.parsedValue!.authenticatedSafe!;
	await source.parseInternalValues({
		safeContents: source.safeContents.map(() => ({
			password: passwordBytes(TEST_PKCS12_PASSWORD)
		}))
	});
	const parsed: { value: pkijs.SafeContents }[] = source.parsedValue.safeContents;
	const safes = parsed
		.map((s) => ({
			privacyMode: 0,
			value: new pkijs.SafeContents({
				safeBags: s.value.safeBags.filter((b) => b.bagId === OID_CERT_BAG)
			})
		}))
		.filter((s) => s.value.safeBags.length);
	const as = new pkijs.AuthenticatedSafe({ parsedValue: { safeContents: safes } });
	await as.makeInternalValues({ safeContents: safes.map(() => ({})) });
	return as;
}

/** A password-integrity PFX over the sample certificates, MAC'd with `iterations`. */
async function macPfx(iterations: number): Promise<string> {
	const pfx = new pkijs.PFX({
		parsedValue: { integrityMode: 0, authenticatedSafe: await authenticatedSafe() }
	});
	await pfx.makeInternalValues({
		password: passwordBytes(PASSWORD),
		iterations,
		pbkdf2HashAlgorithm: 'SHA-256',
		hmacHashAlgorithm: 'SHA-256'
	});
	return encode(pfx);
}

/** An all-zero MAC that no password produces. */
const bogusMac = () =>
	new pkijs.MacData({
		mac: new pkijs.DigestInfo({
			digestAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: SHA256 }),
			digest: new asn1js.OctetString({ valueHex: new ArrayBuffer(32) })
		}),
		macSalt: new asn1js.OctetString({ valueHex: new ArrayBuffer(8) }),
		iterations: 1
	});

/** A PBES2 (PBKDF2 + AES-256-CBC) algorithm identifier with the given iteration count. */
function pbes2(iterationCount: number): pkijs.AlgorithmIdentifier {
	return new pkijs.AlgorithmIdentifier({
		algorithmId: '1.2.840.113549.1.5.13',
		algorithmParams: new pkijs.PBES2Params({
			keyDerivationFunc: new pkijs.AlgorithmIdentifier({
				algorithmId: '1.2.840.113549.1.5.12',
				algorithmParams: new pkijs.PBKDF2Params({
					salt: new asn1js.OctetString({ valueHex: new ArrayBuffer(8) }),
					iterationCount
				}).toSchema()
			}),
			encryptionScheme: new pkijs.AlgorithmIdentifier({
				algorithmId: '2.16.840.1.101.3.4.1.42',
				algorithmParams: new asn1js.OctetString({ valueHex: new ArrayBuffer(16) })
			})
		}).toSchema()
	});
}

/** An unprotected PFX (no MAC) whose authenticated safe holds `contents`. */
function plainPfx(contents: pkijs.ContentInfo[]): string {
	const as = new pkijs.AuthenticatedSafe({ safeContents: contents });
	return encode(
		new pkijs.PFX({
			authSafe: new pkijs.ContentInfo({
				contentType: OID_DATA,
				content: new asn1js.OctetString({ valueHex: as.toSchema().toBER() })
			})
		})
	);
}

/** A plain safe holding one shrouded key bag, encrypted (garbage) under `algorithm`. */
function shroudedKeySafe(algorithm: pkijs.AlgorithmIdentifier): pkijs.ContentInfo {
	const bag = new pkijs.SafeBag({
		bagId: '1.2.840.113549.1.12.10.1.2',
		bagValue: new pkijs.PKCS8ShroudedKeyBag({
			encryptionAlgorithm: algorithm,
			encryptedData: new asn1js.OctetString({ valueHex: new ArrayBuffer(32) })
		})
	});
	return new pkijs.ContentInfo({
		contentType: OID_DATA,
		content: new asn1js.OctetString({
			valueHex: new pkijs.SafeContents({ safeBags: [bag] }).toSchema().toBER()
		})
	});
}

/** An encrypted safe (garbage ciphertext) under `algorithm`. */
function encryptedSafe(algorithm: pkijs.AlgorithmIdentifier): pkijs.ContentInfo {
	return new pkijs.ContentInfo({
		contentType: '1.2.840.113549.1.7.6',
		content: new pkijs.EncryptedData({
			encryptedContentInfo: new pkijs.EncryptedContentInfo({
				contentType: OID_DATA,
				contentEncryptionAlgorithm: algorithm,
				encryptedContent: new asn1js.OctetString({ valueHex: new ArrayBuffer(32) })
			})
		}).toSchema()
	});
}

describe('PKCS#12 MAC iteration bound', () => {
	it('accepts 2,048 iterations and verifies the MAC', async () => {
		const store = await decodePkcs12(await macPfx(2048), PASSWORD);
		expect(store.integrityVerified).toBe(true);
		expect(store.certificateCount).toBe(2);
	});

	it('rejects an iteration count above the limit before deriving anything', async () => {
		const pfx = reparse(await macPfx(2048));
		// 8,000,000 still fits a 3-byte INTEGER, so asn1js reads it back intact;
		// deriving with it would freeze the thread for several seconds.
		pfx.macData!.iterations = 8_000_000;
		const input = encode(pfx);
		const start = performance.now();
		await expect(decodePkcs12(input, PASSWORD)).rejects.toThrowError(
			`This PKCS#12 file asks for 8000000 MAC iterations, above the ${MAX_PKCS12_ITERATIONS} this tool accepts.`
		);
		expect(performance.now() - start).toBeLessThan(250);
	});

	it('rejects an oversized INTEGER rather than deriving with 1 iteration', async () => {
		const pfx = reparse(await macPfx(1));
		pfx.macData!.iterations = 100_000_000; // four content bytes: asn1js reads 0
		await expect(decodePkcs12(encode(pfx), PASSWORD)).rejects.toThrowError(
			'This PKCS#12 file declares an invalid MAC iteration count.'
		);
	});

	it('still rejects a wrong password and a tampered MAC, and accepts a missing MAC', async () => {
		const base = await macPfx(2048);
		await expect(decodePkcs12(base, 'WRONG')).rejects.toThrowError(INCORRECT);

		const tampered = reparse(base);
		const digest = new Uint8Array(tampered.macData!.mac.digest.valueBlock.valueHexView);
		digest[0] ^= 1;
		tampered.macData!.mac.digest = new asn1js.OctetString({ valueHex: digest.buffer });
		await expect(decodePkcs12(encode(tampered), PASSWORD)).rejects.toThrowError(INCORRECT);

		const noMac = reparse(base);
		delete noMac.macData;
		const store = await decodePkcs12(encode(noMac), 'anything');
		expect(store.integrityVerified).toBe(false);
		expect(store.certificateCount).toBe(2);
	});
});

describe('PKCS#12 public-key integrity', () => {
	async function signedPfx(withBogusMac: boolean): Promise<string> {
		const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
			'sign',
			'verify'
		]);
		const signer = await X509CertificateGenerator.createSelfSigned({
			serialNumber: '01',
			name: 'CN=Dummy PFX signer',
			keys,
			signingAlgorithm: { name: 'ECDSA', hash: 'SHA-256' }
		});
		const pfx = new pkijs.PFX({
			parsedValue: { integrityMode: 1, authenticatedSafe: await authenticatedSafe() }
		});
		await pfx.makeInternalValues({
			signingCertificate: pkijs.Certificate.fromBER(signer.rawData),
			privateKey: keys.privateKey,
			hashAlgorithm: 'SHA-256'
		});
		if (withBogusMac) pfx.macData = bogusMac();
		return encode(pfx);
	}

	it.each([false, true])(
		'refuses a signed container by name, whatever the password (bogus MAC: %s)',
		async (mac) => {
			const input = await signedPfx(mac);
			for (const password of [PASSWORD, 'WRONG', '']) {
				await expect(decodePkcs12(input, password)).rejects.toThrowError(
					/uses public-key integrity \(a signature, not a password MAC\)/
				);
			}
		}
	);
});

describe('PKCS#12 PBKDF2 iteration bound', () => {
	it('rejects an encrypted safe or a shrouded key above the limit', async () => {
		await expect(
			decodePkcs12(plainPfx([encryptedSafe(pbes2(MAX_PKCS12_ITERATIONS + 1))]), '')
		).rejects.toThrowError(/1000001 encryption iterations, above the 1000000/);
		await expect(
			decodePkcs12(plainPfx([shroudedKeySafe(pbes2(MAX_PKCS12_ITERATIONS + 1))]), '')
		).rejects.toThrowError(/1000001 key encryption iterations, above the 1000000/);
		await expect(
			decodePkcs12(plainPfx([shroudedKeySafe(pbes2(100_000_000))]), '')
		).rejects.toThrowError('This PKCS#12 file declares an invalid key encryption iteration count.');
	});

	it('lets an in-range count through to decryption', async () => {
		await expect(decodePkcs12(plainPfx([encryptedSafe(pbes2(2048))]), '')).rejects.toThrowError(
			'Could not decrypt the content, incorrect password.'
		);
		const store = await decodePkcs12(plainPfx([shroudedKeySafe(pbes2(2048))]), '');
		expect(store.keys).toEqual([{ friendlyName: null, algorithm: null, encrypted: true }]);
	});

	it('leaves other schemes and malformed parameters to pkijs', async () => {
		const legacy = new pkijs.AlgorithmIdentifier({
			algorithmId: '1.2.840.113549.1.12.1.3', // pbeWithSHAAnd3-KeyTripleDES-CBC
			algorithmParams: new asn1js.Null()
		});
		const malformed = new pkijs.AlgorithmIdentifier({
			algorithmId: '1.2.840.113549.1.5.13',
			algorithmParams: new asn1js.Null()
		});
		for (const algorithm of [legacy, malformed]) {
			const store = await decodePkcs12(plainPfx([shroudedKeySafe(algorithm)]), '');
			expect(store.keys).toEqual([{ friendlyName: null, algorithm: null, encrypted: true }]);
		}
	});
});
