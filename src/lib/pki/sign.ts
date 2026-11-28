/**
 * Certificate issuance signed by an existing CA, entirely in the browser.
 * The CA private key is imported into WebCrypto and never leaves the page.
 */
// @peculiar/x509 v2 requires a Reflect metadata polyfill on the consumer side.
import '@abraham/reflection';
import {
	X509Certificate,
	X509CertificateGenerator,
	BasicConstraintsExtension,
	KeyUsagesExtension,
	KeyUsageFlags,
	ExtendedKeyUsageExtension,
	SubjectAlternativeNameExtension,
	SubjectKeyIdentifierExtension,
	AuthorityKeyIdentifierExtension,
	Pkcs10CertificateRequest,
	cryptoProvider,
	type Extension,
	type PublicKeyType
} from '@peculiar/x509';
import { pemToDer, derToPem, assertInputSize, pemToX509Der } from './pem';
import { isValidDate } from './format';
import { certificateExtensions, extensionByOid } from './parse';
import {
	ALGORITHMS,
	KEY_ALGORITHM_LABELS,
	randomSerial,
	buildName,
	webCrypto,
	assertValidityDays,
	normalizeDnsSans,
	type KeyAlgorithmChoice
} from './generate';

export type CaContext = {
	cert: X509Certificate;
	key: CryptoKey;
	signingAlgorithm: { name: string; hash?: string };
	/** Non-blocking issues detected at import time. */
	warnings: string[];
};

type CaAlgo = {
	import: RsaHashedImportParams | EcKeyImportParams | Algorithm;
	sign: { name: string; hash?: string };
};

function errMessage(e: unknown): string {
	return e instanceof Error ? e.message : String(e);
}

/** Map the CA certificate's public-key algorithm to WebCrypto import/sign params. */
function caAlgorithm(cert: X509Certificate): CaAlgo {
	const alg = cert.publicKey.algorithm as { name: string; namedCurve?: string };
	switch (alg.name) {
		case 'RSASSA-PKCS1-v1_5':
			return {
				import: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
				sign: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
			};
		case 'ECDSA': {
			const curve = alg.namedCurve ?? '';
			const hash =
				curve === 'P-256'
					? 'SHA-256'
					: curve === 'P-384'
						? 'SHA-384'
						: curve === 'P-521'
							? 'SHA-512'
							: '';
			if (!hash) throw new Error(`Unsupported EC curve for a CA key: ${curve || 'unknown'}.`);
			return { import: { name: 'ECDSA', namedCurve: curve }, sign: { name: 'ECDSA', hash } };
		}
		case 'Ed25519':
			return { import: { name: 'Ed25519' }, sign: { name: 'Ed25519' } };
		default:
			throw new Error(
				`Unsupported CA key type: ${alg.name}. Supported: RSA (PKCS#1 v1.5), EC P-256/P-384/P-521, Ed25519.`
			);
	}
}

/**
 * Parse the CA certificate, import its private key into WebCrypto and verify
 * that both belong together (sign/verify probe). Throws on any hard failure,
 * including a certificate that is not allowed to sign certificates
 * (RFC 5280 4.2.1.9 and 4.2.1.3: cA must be set, and keyCertSign when Key
 * Usage is present). `warnings` reports a CA outside its validity period:
 * it can still sign, but nothing it issues will verify.
 */
export async function importCa(certPem: string, keyPem: string): Promise<CaContext> {
	assertInputSize(certPem);
	assertInputSize(keyPem);
	const crypto = webCrypto();
	cryptoProvider.set(crypto);

	if (/-----BEGIN ENCRYPTED PRIVATE KEY-----/.test(keyPem)) {
		throw new Error(
			'This private key is encrypted, which is not supported. Decrypt it first: openssl pkey -in encrypted.key -out clear.key'
		);
	}

	let cert: X509Certificate;
	try {
		cert = new X509Certificate(pemToX509Der(certPem));
	} catch (e) {
		throw new Error(`The CA certificate could not be parsed (${errMessage(e)}).`, { cause: e });
	}

	const algo = caAlgorithm(cert);

	let key: CryptoKey;
	try {
		const der = pemToDer(keyPem);
		key = await crypto.subtle.importKey('pkcs8', der as BufferSource, algo.import, false, ['sign']);
	} catch (e) {
		throw new Error(
			`The CA private key could not be imported as PKCS#8 (${errMessage(e)}). It must be an unencrypted "BEGIN PRIVATE KEY" block matching the certificate's key type.`,
			{ cause: e }
		);
	}

	// Sign/verify probe: proves the pasted key is the certificate's key.
	const probe = crypto.getRandomValues(new Uint8Array(32));
	let matches: boolean;
	try {
		const publicKey = await cert.publicKey.export(algo.import, ['verify'], crypto);
		const signature = await crypto.subtle.sign(algo.sign, key, probe);
		matches = await crypto.subtle.verify(algo.sign, publicKey, signature, probe);
	} catch {
		matches = false;
	}
	if (!matches) throw new Error('The private key does not match the CA certificate.');

	// Review F28: issuing from a non-CA used to be a warning, yet every
	// conforming verifier rejects the resulting chain. Refuse instead.
	// Read one extension at a time: a malformed neighbour must not hide them.
	const extensions = certificateExtensions(cert);
	// Present but unreadable is not absent: an absent Key Usage allows signing,
	// an unreadable one might be the constraint that forbids it. Refuse.
	for (const [oid, name] of [
		['2.5.29.19', 'Basic Constraints'],
		['2.5.29.15', 'Key Usage']
	]) {
		if (extensions.some((e) => e.oid === oid && !e.parsed)) {
			throw new Error(
				`This CA certificate carries a ${name} extension that cannot be read: it cannot issue certificates.`
			);
		}
	}
	const bc = extensionByOid<BasicConstraintsExtension>(extensions, '2.5.29.19');
	if (!bc?.ca) {
		throw new Error(
			'This certificate is not a CA (Basic Constraints cA is not set): it cannot issue certificates. Import a CA certificate and its key.'
		);
	}
	const ku = extensionByOid<KeyUsagesExtension>(extensions, '2.5.29.15');
	if (ku && !(ku.usages & KeyUsageFlags.keyCertSign)) {
		throw new Error(
			'This CA certificate does not allow certificate signing (Key Usage lacks keyCertSign): it cannot issue certificates.'
		);
	}
	const warnings: string[] = [];
	const now = new Date();
	// An Invalid Date compares false both ways and would pass both checks below.
	if (!isValidDate(cert.notBefore) || !isValidDate(cert.notAfter)) {
		warnings.push(
			"This CA certificate's validity dates cannot be read: certificates it issues may not verify."
		);
	}
	if (cert.notAfter < now) {
		warnings.push(
			`This CA certificate expired on ${cert.notAfter.toISOString().slice(0, 10)}: certificates it issues will not verify.`
		);
	}
	if (cert.notBefore > now) {
		warnings.push(
			`This CA certificate is not valid before ${cert.notBefore.toISOString().slice(0, 10)}: certificates it issues will not verify until then.`
		);
	}

	return { cert, key, signingAlgorithm: algo.sign, warnings };
}

export type IssueSubject =
	{ kind: 'generate'; keyAlgorithm: KeyAlgorithmChoice } | { kind: 'csr'; csrPem: string };

export type IssueOptions = {
	commonName: string;
	organization?: string;
	country?: string;
	validityDays: number;
	/** DNS Subject Alternative Names. */
	sans: string[];
	/** Issue an intermediate CA (Basic Constraints cA = true). */
	isCa: boolean;
	subject: IssueSubject;
};

export type IssuedCertificate = {
	certificatePem: string;
	/** Only present when the tool generated the key pair. */
	privateKeyPem?: string;
	/** Issued certificate followed by the CA certificate. */
	fullchainPem: string;
	warnings: string[];
};

/**
 * Issue a certificate signed by the imported CA. The subject key pair is
 * either generated locally or taken from a verified CSR (Task 4).
 */
export async function issueCertificate(
	ca: CaContext,
	opts: IssueOptions
): Promise<IssuedCertificate> {
	if (!opts.commonName.trim()) throw new Error('The Common Name (CN) is required.');
	assertValidityDays(opts.validityDays);
	const subject = buildName(opts);
	const sans = normalizeDnsSans(opts.sans);

	// RFC 5280 4.2.1.9: pathLenConstraint 0 forbids any CA below this one, and
	// n > 0 allows n more levels, so the sub-CA carries n - 1. Without a
	// constraint on the issuer, none is added.
	let pathLength: number | undefined;
	if (opts.isCa) {
		const bc = extensionByOid<BasicConstraintsExtension>(
			certificateExtensions(ca.cert),
			'2.5.29.19'
		);
		if (bc?.pathLength === 0) {
			throw new Error(
				'This CA has a path length constraint of 0: it may only issue end-entity certificates, not an intermediate CA.'
			);
		}
		if (bc?.pathLength !== undefined) pathLength = bc.pathLength - 1;
	}

	const crypto = webCrypto();
	cryptoProvider.set(crypto);

	let publicKey: PublicKeyType;
	let privateKeyPem: string | undefined;

	if (opts.subject.kind === 'generate') {
		const spec = ALGORITHMS[opts.subject.keyAlgorithm];
		let keys: CryptoKeyPair;
		try {
			keys = (await crypto.subtle.generateKey(spec.generate, true, [
				'sign',
				'verify'
			])) as CryptoKeyPair;
		} catch (e) {
			throw new Error(
				`This browser cannot generate a ${KEY_ALGORITHM_LABELS[opts.subject.keyAlgorithm]} key.`,
				{ cause: e }
			);
		}
		publicKey = keys.publicKey;
		const pkcs8 = await crypto.subtle.exportKey('pkcs8', keys.privateKey);
		privateKeyPem = derToPem(new Uint8Array(pkcs8), 'PRIVATE KEY');
	} else {
		publicKey = await csrPublicKey(opts.subject.csrPem, crypto); // Task 4
	}

	const notBefore = new Date(Date.now() - 60_000); // 1 min in the past for clock skew
	const notAfter = new Date(notBefore.getTime() + opts.validityDays * 86_400_000);

	const warnings: string[] = [];
	// An unreadable CA expiry compares false and used to suppress the warning.
	if (!isValidDate(ca.cert.notAfter)) {
		warnings.push(
			"The CA certificate's expiry date cannot be read; the chain may not verify for the requested validity."
		);
	} else if (notAfter > ca.cert.notAfter) {
		warnings.push(
			`The requested validity ends after the CA certificate expires (${ca.cert.notAfter.toISOString().slice(0, 10)}); the chain will not verify past that date.`
		);
	}

	const keyUsage = opts.isCa
		? KeyUsageFlags.keyCertSign | KeyUsageFlags.cRLSign
		: KeyUsageFlags.digitalSignature | KeyUsageFlags.keyEncipherment;

	const extensions: Extension[] = [
		new BasicConstraintsExtension(opts.isCa, pathLength, true),
		new KeyUsagesExtension(keyUsage, true),
		await SubjectKeyIdentifierExtension.create(publicKey, false, crypto),
		await AuthorityKeyIdentifierExtension.create(ca.cert.publicKey, false, crypto)
	];
	if (!opts.isCa) {
		// serverAuth + clientAuth
		extensions.push(
			new ExtendedKeyUsageExtension(['1.3.6.1.5.5.7.3.1', '1.3.6.1.5.5.7.3.2'], false)
		);
	}
	if (sans.length) {
		extensions.push(
			new SubjectAlternativeNameExtension(sans.map((value) => ({ type: 'dns' as const, value })))
		);
	}

	const cert = await X509CertificateGenerator.create({
		serialNumber: randomSerial(crypto),
		subject,
		issuer: ca.cert.subjectName,
		notBefore,
		notAfter,
		signingAlgorithm: ca.signingAlgorithm,
		publicKey,
		signingKey: ca.key,
		extensions
	});

	const certificatePem = cert.toString('pem');
	return {
		certificatePem,
		privateKeyPem,
		fullchainPem: `${certificatePem}\n${ca.cert.toString('pem')}\n`,
		warnings
	};
}

/**
 * Parse and verify a PKCS#10 request, returning its public key. `decodeCsr`
 * (parse.ts) does not check the signature, so it is verified here: a CSR
 * whose proof-of-possession fails must not be certified.
 */
async function csrPublicKey(csrPem: string, crypto: Crypto): Promise<PublicKeyType> {
	assertInputSize(csrPem);
	let csr: Pkcs10CertificateRequest;
	try {
		csr = new Pkcs10CertificateRequest(pemToX509Der(csrPem));
	} catch (e) {
		throw new Error(`This does not look like a PKCS#10 request (${errMessage(e)}).`, {
			cause: e
		});
	}
	let valid: boolean;
	try {
		valid = await csr.verify(crypto);
	} catch {
		valid = false;
	}
	if (!valid) throw new Error('The CSR signature is invalid; refusing to certify its key.');
	// Key policy: the bit length is the one weak parameter WebCrypto reads
	// reliably here (a curve it does not know already fails the verify above).
	const alg = csr.publicKey.algorithm as { modulusLength?: number };
	if (alg.modulusLength !== undefined && alg.modulusLength < 2048) {
		throw new Error(
			`The CSR carries a ${alg.modulusLength}-bit RSA key; refusing to certify RSA keys under 2048 bits.`
		);
	}
	return csr.publicKey;
}
