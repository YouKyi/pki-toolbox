/**
 * PKCS#12 (.p12 / .pfx) decoding, via pkijs.
 *
 * The container is opened with the supplied password: the MAC integrity is
 * verified, every certificate bag is decoded with the shared certificate
 * parser, and private-key bags are reported but never displayed. Only
 * password integrity (a MAC) is supported: a container protected by a
 * signature (public-key integrity) is refused with a message that says so.
 */
import * as pkijs from 'pkijs';
import type * as asn1js from 'asn1js';
import { ensurePkijsEngine, toArrayBuffer, passwordBytes } from './engine';
import { pemToDer, derToPem, assertInputSize } from './pem';
import { decodeCertificate, type DecodedCertificate } from './parse';

const OID_CERT_BAG = '1.2.840.113549.1.12.10.1.3';
const OID_KEY_BAG = '1.2.840.113549.1.12.10.1.1';
const OID_SHROUDED_KEY_BAG = '1.2.840.113549.1.12.10.1.2';
const OID_X509_CERTIFICATE = '1.2.840.113549.1.9.22.1';
const OID_FRIENDLY_NAME = '1.2.840.113549.1.9.20';
const OID_SIGNED_DATA = '1.2.840.113549.1.7.2';
const OID_ENCRYPTED_DATA = '1.2.840.113549.1.7.6';
const OID_PBES2 = '1.2.840.113549.1.5.13';

/**
 * Highest MAC or PBKDF2 iteration count accepted. Real keystores use 2,048
 * (OpenSSL, Java) up to a few hundred thousand; the MAC key derivation runs
 * as a plain JavaScript loop on the main thread at about 0.6 to 1.4
 * microseconds per iteration, so this caps the freeze at roughly one second
 * instead of letting a crafted file pick millions of iterations per attempt.
 */
export const MAX_PKCS12_ITERATIONS = 1_000_000;

const KEY_ALGORITHMS: Record<string, string> = {
	'1.2.840.113549.1.1.1': 'RSA',
	'1.2.840.10045.2.1': 'EC',
	'1.3.101.112': 'Ed25519',
	'1.3.101.113': 'Ed448'
};

export type Pkcs12Key = {
	friendlyName: string | null;
	algorithm: string | null;
	encrypted: boolean;
};

export type DecodedPkcs12 = {
	kind: 'pkcs12';
	integrityVerified: boolean;
	certificateCount: number;
	certificates: DecodedCertificate[];
	keyCount: number;
	keys: Pkcs12Key[];
};

function readFriendlyName(bag: pkijs.SafeBag): string | null {
	const attr = bag.bagAttributes?.find((a) => a.type === OID_FRIENDLY_NAME);
	const block = attr?.values?.[0] as { valueBlock?: { value?: unknown } } | undefined;
	const value = block?.valueBlock?.value;
	return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * Reject an iteration count before any key derivation runs on it. asn1js reads
 * an INTEGER of four or more content bytes as 0 (and pkijs would then derive
 * with 1 iteration), so anything below 1 is a value that did not round-trip.
 * `undefined` is the DER default of 1.
 */
function assertIterations(count: number | undefined, what: string): void {
	if (count === undefined) return;
	if (count < 1) throw new Error(`This PKCS#12 file declares an invalid ${what} iteration count.`);
	if (count > MAX_PKCS12_ITERATIONS) {
		throw new Error(
			`This PKCS#12 file asks for ${count} ${what} iterations, above the ${MAX_PKCS12_ITERATIONS} this tool accepts.`
		);
	}
}

/**
 * The PBKDF2 iteration count of a PBES2 encryption, read before decryption.
 * Any other scheme, or parameters that do not parse, give `undefined`: pkijs
 * then rejects them itself when it tries to decrypt.
 */
function pbkdf2Iterations(algorithm: () => pkijs.AlgorithmIdentifier): number | undefined {
	try {
		const alg = algorithm();
		if (alg.algorithmId !== OID_PBES2) return undefined;
		const pbes2 = new pkijs.PBES2Params({ schema: alg.algorithmParams });
		return new pkijs.PBKDF2Params({ schema: pbes2.keyDerivationFunc.algorithmParams })
			.iterationCount;
	} catch {
		return undefined;
	}
}

async function readKeyAlgorithm(bag: pkijs.SafeBag, password: ArrayBuffer): Promise<string | null> {
	try {
		const bagValue = bag.bagValue as {
			parseInternalValues?: (p: { password: ArrayBuffer }) => Promise<unknown>;
			parsedValue?: pkijs.PrivateKeyInfo;
			privateKeyAlgorithm?: { algorithmId: string };
		};
		if (typeof bagValue.parseInternalValues === 'function') {
			await bagValue.parseInternalValues({ password });
		}
		const oid =
			bagValue.parsedValue?.privateKeyAlgorithm?.algorithmId ??
			bagValue.privateKeyAlgorithm?.algorithmId;
		if (!oid) return null;
		return KEY_ALGORITHMS[oid] ?? oid;
	} catch {
		return null;
	}
}

/** Decode a PKCS#12 file (PEM- or DER-wrapped) using the given password. */
export async function decodePkcs12(input: string, password: string): Promise<DecodedPkcs12> {
	assertInputSize(input);
	ensurePkijsEngine();
	const pwd = passwordBytes(password);

	let pfx: pkijs.PFX;
	try {
		pfx = pkijs.PFX.fromBER(toArrayBuffer(pemToDer(input)));
	} catch (e) {
		throw new Error(
			`This does not look like a PKCS#12 file (${e instanceof Error ? e.message : String(e)}).`,
			{ cause: e }
		);
	}

	// pkijs never computes the MAC of a signed container, it checks the
	// signature with the signer certificate the file itself embeds: that proves
	// neither a password nor an origin, so such files are refused by name.
	if (pfx.authSafe.contentType === OID_SIGNED_DATA) {
		throw new Error(
			'This PKCS#12 file uses public-key integrity (a signature, not a password MAC), which this tool does not open.'
		);
	}
	assertIterations(pfx.macData?.iterations, 'MAC');

	const hasMac = !!pfx.macData;
	try {
		await pfx.parseInternalValues({ password: pwd, checkIntegrity: hasMac });
	} catch (e) {
		throw new Error('Incorrect password, or invalid PKCS#12 file integrity.', {
			cause: e
		});
	}

	const authSafe = pfx.parsedValue?.authenticatedSafe;
	// pkijs either sets authenticatedSafe or throws in parseInternalValues above.
	/* v8 ignore next -- @preserve */
	if (!authSafe) throw new Error('This PKCS#12 file contains no usable content.');

	for (const info of authSafe.safeContents) {
		if (info.contentType !== OID_ENCRYPTED_DATA) continue;
		assertIterations(
			// Parsed from a copy: a pkijs schema parse consumes the ASN.1 object it
			// is given, which would break the decryption below.
			pbkdf2Iterations(
				() =>
					pkijs.EncryptedData.fromBER((info.content as asn1js.BaseBlock).toBER())
						.encryptedContentInfo.contentEncryptionAlgorithm
			),
			'encryption'
		);
	}

	try {
		await authSafe.parseInternalValues({
			safeContents: Array.from({ length: authSafe.safeContents.length }, () => ({
				password: pwd
			}))
		});
	} catch (e) {
		throw new Error('Could not decrypt the content, incorrect password.', { cause: e });
	}

	const certificates: DecodedCertificate[] = [];
	const keys: Pkcs12Key[] = [];

	for (const safeContent of authSafe.parsedValue.safeContents) {
		for (const bag of safeContent.value.safeBags) {
			if (bag.bagId === OID_CERT_BAG) {
				const certBag = bag.bagValue as pkijs.CertBag;
				const parsed = certBag.parsedValue;
				if (certBag.certId === OID_X509_CERTIFICATE && parsed instanceof pkijs.Certificate) {
					const der = new Uint8Array(parsed.toSchema().toBER());
					certificates.push(await decodeCertificate(derToPem(der)));
				}
			} else if (bag.bagId === OID_KEY_BAG || bag.bagId === OID_SHROUDED_KEY_BAG) {
				if (bag.bagId === OID_SHROUDED_KEY_BAG) {
					assertIterations(
						pbkdf2Iterations(() => (bag.bagValue as pkijs.PKCS8ShroudedKeyBag).encryptionAlgorithm),
						'key encryption'
					);
				}
				keys.push({
					friendlyName: readFriendlyName(bag),
					algorithm: await readKeyAlgorithm(bag, pwd),
					encrypted: bag.bagId === OID_SHROUDED_KEY_BAG
				});
			}
		}
	}

	return {
		kind: 'pkcs12',
		// True only when the password-integrity branch ran with the MAC check on
		// and passed: parseInternalValues throws on a MAC mismatch.
		integrityVerified: hasMac && pfx.parsedValue?.integrityMode === 0,
		certificateCount: certificates.length,
		certificates,
		keyCount: keys.length,
		keys
	};
}
