/**
 * RSA key size from the modulus, not from the library. `@peculiar/x509`
 * reports `modulusLength` as the INTEGER's octet count times eight, so a real
 * 512-bit key whose modulus carries leading zero octets used to show as
 * "RSA 2048-bit" on a validly signed CSR or self-signed certificate.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import * as asn1js from 'asn1js';
import '@abraham/reflection';
import {
	PublicKey,
	X509Certificate,
	X509CertificateGenerator,
	Pkcs10CertificateRequest,
	Pkcs10CertificateRequestGenerator
} from '@peculiar/x509';
import { decodeCertificate, decodeCsr } from '#lib/pki/parse.js';
import { humanKeyAlgorithm } from '#lib/pki/format.js';
import { derToPem } from '#lib/pki/pem.js';

const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const ab = (u8: Uint8Array): ArrayBuffer =>
	u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;

/** An INTEGER with exactly these content octets, so no normalisation sneaks in. */
const rawInt = (bytes: Uint8Array) =>
	new asn1js.Primitive({ idBlock: { tagClass: 1, tagNumber: 2 }, valueHex: ab(bytes) });

/** Re-encode an RSA SPKI with its modulus left-padded to `octets` content octets. */
function padSpki(spki: ArrayBuffer, octets: number): ArrayBuffer {
	const root = asn1js.fromBER(spki).result as asn1js.Sequence;
	const bits = root.valueBlock.value[1] as asn1js.BitString;
	const rsa = asn1js.fromBER(bits.valueBlock.valueHexView).result as asn1js.Sequence;
	const [n, e] = rsa.valueBlock.value as asn1js.Integer[];
	const value = n.valueBlock.valueHexView;
	const stripped = value[0] === 0 ? value.slice(1) : value;
	const padded = new Uint8Array(octets);
	padded.set(stripped, octets - stripped.length);
	const key = new asn1js.Sequence({ value: [rawInt(padded), rawInt(e.valueBlock.valueHexView)] });
	root.valueBlock.value[1] = new asn1js.BitString({ valueHex: key.toBER() });
	return root.toBER();
}

/** An RSA SPKI around arbitrary RSAPublicKey content (no key behind it). */
function spkiAround(subjectPublicKey: asn1js.AsnType): ArrayBuffer {
	return new asn1js.Sequence({
		value: [
			new asn1js.Sequence({
				value: [new asn1js.ObjectIdentifier({ value: '1.2.840.113549.1.1.1' }), new asn1js.Null()]
			}),
			new asn1js.BitString({ valueHex: subjectPublicKey.toBER() })
		]
	}).toBER();
}

const rsaKey = (modulus: Uint8Array) =>
	spkiAround(new asn1js.Sequence({ value: [rawInt(modulus), rawInt(new Uint8Array([1, 0, 1]))] }));

async function rsaKeys(modulusLength: number) {
	return crypto.subtle.generateKey(
		{ ...RSA, modulusLength, publicExponent: new Uint8Array([1, 0, 1]) },
		true,
		['sign', 'verify']
	);
}

/** A CSR validly signed by `keys`, carrying `spki` (padded or not) as its key. */
async function csrWith(keys: CryptoKeyPair, spki: ArrayBuffer): Promise<string> {
	const tmpl = await Pkcs10CertificateRequestGenerator.create({
		name: 'CN=weak.example',
		keys,
		signingAlgorithm: RSA
	});
	const root = asn1js.fromBER(tmpl.rawData).result as asn1js.Sequence;
	const info = root.valueBlock.value[0] as asn1js.Sequence;
	// CertificationRequestInfo: version, subject, subjectPKInfo, attributes.
	info.valueBlock.value[2] = asn1js.fromBER(spki).result;
	const sig = await crypto.subtle.sign(RSA.name, keys.privateKey, info.toBER());
	root.valueBlock.value[2] = new asn1js.BitString({ valueHex: sig });
	return derToPem(new Uint8Array(root.toBER()), 'CERTIFICATE REQUEST');
}

/** A self-signed certificate validly signed by `keys`, carrying `spki` as its key. */
async function certWith(keys: CryptoKeyPair, spki: ArrayBuffer): Promise<string> {
	const cert = await X509CertificateGenerator.create({
		serialNumber: '01',
		subject: 'CN=weak.example',
		issuer: 'CN=weak.example',
		notBefore: new Date('2026-01-01T00:00:00Z'),
		notAfter: new Date('2027-01-01T00:00:00Z'),
		signingAlgorithm: RSA,
		publicKey: new PublicKey(spki),
		signingKey: keys.privateKey
	});
	return cert.toString('pem');
}

describe('RSA key size, a real 512-bit key with a padded modulus', () => {
	let keys: CryptoKeyPair;
	let spki: ArrayBuffer;
	beforeAll(async () => {
		keys = await rsaKeys(512);
		spki = await crypto.subtle.exportKey('spki', keys.publicKey);
	});

	for (const octets of [257, 513]) {
		it(`reports 512 bits on a CSR padded to ${octets} octets`, async () => {
			const pem = await csrWith(keys, padSpki(spki, octets));
			expect(await new Pkcs10CertificateRequest(pem).verify()).toBe(true);
			const csr = await decodeCsr(pem);
			expect(csr.publicKey.bits).toBe(512);
			expect(csr.publicKey.label).toBe('RSA 512-bit (non-minimal modulus encoding)');
		});

		it(`reports 512 bits on a self-signed certificate padded to ${octets} octets`, async () => {
			const pem = await certWith(keys, padSpki(spki, octets));
			expect(await new X509Certificate(pem).verify()).toBe(true);
			const cert = await decodeCertificate(pem);
			expect(cert.publicKey.bits).toBe(512);
			expect(cert.publicKey.label).toBe('RSA 512-bit (non-minimal modulus encoding)');
		});
	}

	it('reports the unpadded key as a plain 512-bit key', async () => {
		const csr = await decodeCsr(await csrWith(keys, spki));
		expect(csr.publicKey.label).toBe('RSA 512-bit');
		const cert = await decodeCertificate(await certWith(keys, spki));
		expect(cert.publicKey.label).toBe('RSA 512-bit');
	});
});

describe('RSA key size, minimal keys', () => {
	for (const size of [2048, 4096]) {
		it(`reports a ${size}-bit key at its true size, unflagged`, async () => {
			const keys = await rsaKeys(size);
			const spki = await crypto.subtle.exportKey('spki', keys.publicKey);
			const cert = await decodeCertificate(await certWith(keys, spki));
			expect(cert.publicKey.bits).toBe(size);
			expect(cert.publicKey.label).toBe(`RSA ${size}-bit`);
		}, 30_000);
	}

	it('counts the bits of a top octet below 0x80', () => {
		// 0x01 then 256 octets: 2049 bits, minimally encoded without a 0x00.
		const modulus = new Uint8Array(257).fill(0xff);
		modulus[0] = 0x01;
		const info = humanKeyAlgorithm(
			{ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2056 },
			rsaKey(modulus)
		);
		expect(info).toEqual({ family: 'RSA', bits: 2049, label: 'RSA 2049-bit' });
	});

	it('flags a single 0x00 that a top octet below 0x80 does not need', () => {
		const modulus = new Uint8Array(258).fill(0xff);
		modulus[0] = 0x00;
		modulus[1] = 0x01;
		expect(humanKeyAlgorithm({ name: 'RSA-PSS' }, rsaKey(modulus)).label).toBe(
			'RSA 2049-bit (non-minimal modulus encoding)'
		);
	});
});

describe('RSA key size, falls back to the library value', () => {
	const algo = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048 };
	const cases: [string, ArrayBuffer][] = [
		['not DER at all', new Uint8Array([0xde, 0xad]).buffer],
		['not a SEQUENCE', new asn1js.Integer({ value: 1 }).toBER()],
		['no BIT STRING key', new asn1js.Sequence({ value: [new asn1js.Null()] }).toBER()],
		['a key that is not a SEQUENCE', spkiAround(new asn1js.Null())],
		[
			'a modulus that is not an INTEGER',
			spkiAround(new asn1js.Sequence({ value: [new asn1js.Null()] }))
		],
		['an all-zero modulus', rsaKey(new Uint8Array(4))]
	];
	for (const [name, spki] of cases) {
		it(`when the SPKI is ${name}`, () => {
			expect(humanKeyAlgorithm(algo, spki)).toEqual({
				family: 'RSA',
				bits: 2048,
				label: 'RSA 2048-bit'
			});
		});
	}
});

describe('non-RSA keys ignore the SPKI', () => {
	it('labels an EC key by its curve', async () => {
		const alg = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
		const keys = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
		const cert = await X509CertificateGenerator.createSelfSigned({
			serialNumber: '01',
			name: 'CN=ec.example',
			keys,
			signingAlgorithm: alg
		});
		expect((await decodeCertificate(cert.toString('pem'))).publicKey).toEqual({
			family: 'EC',
			curve: 'P-256',
			label: 'EC (P-256)'
		});
	});

	it('labels an Ed25519 key by its curve', async () => {
		const alg = { name: 'Ed25519' };
		const keys = (await crypto.subtle.generateKey(alg, true, ['sign', 'verify'])) as CryptoKeyPair;
		const cert = await X509CertificateGenerator.createSelfSigned({
			serialNumber: '01',
			name: 'CN=ed.example',
			keys,
			signingAlgorithm: alg
		});
		expect((await decodeCertificate(cert.toString('pem'))).publicKey).toEqual({
			family: 'EdDSA',
			curve: 'Ed25519',
			label: 'Ed25519'
		});
	});
});
