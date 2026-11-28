/**
 * Certificate-chain decoding and validation.
 *
 * Each link is verified cryptographically: the signature of certificate i is
 * checked against the public key of certificate i+1 (and the final root is
 * checked against its own key). A signature alone does not make a chain, so
 * each link is also checked the way a path validator would: the issuer must be
 * a CA allowed to sign certificates, names must chain, path length limits must
 * hold and every certificate must be valid today. No trust store is consulted:
 * a consistent chain ending in a self-signed CA is not a trusted chain.
 */
// @peculiar/x509 v2 requires a Reflect metadata polyfill on the consumer side.
import '@abraham/reflection';
import { X509Certificate, cryptoProvider } from '@peculiar/x509';
import {
	splitBlocks,
	assertInputSize,
	certificatePem,
	isCertificateLabel,
	pemToX509Der,
	unreadBlocks
} from './pem';
import { decodeCertificate, isSignedBy, type DecodedCertificate } from './parse';

export type ChainRole = 'leaf' | 'intermediate' | 'root';

export type ChainLink = {
	/** Position in the pasted chain (0 = first). */
	index: number;
	certificate: DecodedCertificate;
	role: ChainRole;
	/**
	 * True when this certificate's signature is cryptographically verified
	 * against the next certificate's public key. `null` for the last link.
	 */
	issuedByNext: boolean | null;
};

export type ChainProblemKind =
	| 'signature'
	| 'issuer-not-ca'
	| 'issuer-key-usage'
	| 'name-mismatch'
	| 'path-length'
	| 'validity'
	| 'self-signature'
	| 'last-not-ca';

/** One reason the chain does not hold, tied to the certificate it is about. */
export type ChainProblem = { index: number; kind: ChainProblemKind; message: string };

export type DecodedChain = {
	links: ChainLink[];
	/** Every check that failed, in chain order. Empty when the chain is consistent. */
	problems: ChainProblem[];
	/**
	 * True when no problem was found: signatures, CA flags, key usage, names,
	 * path lengths and validity all hold up to the last certificate. The root
	 * may be missing (normal for a TLS bundle).
	 */
	consistent: boolean;
	/** True when the chain is consistent AND ends in a self-signed CA certificate. */
	complete: boolean;
	/** BEGIN markers of the paste whose block was not read as a certificate. */
	ignored: number;
};

const OID_KEY_USAGE = '2.5.29.15';

/**
 * Name-based adjacency check (POC-compatible, kept for quick comparisons and
 * tests). `result[i]` is `true` when `certs[i].issuer` equals
 * `certs[i + 1].subject`. This only compares Distinguished Name strings; use
 * `decodeChain` for real cryptographic verification.
 */
export function validateChain(certs: { issuer: string; subject: string }[]): boolean[] {
	return certs.slice(0, -1).map((cert, i) => cert.issuer === certs[i + 1].subject);
}

function classifyRole(cert: DecodedCertificate): ChainRole {
	if (cert.isSelfSigned && cert.isCA) return 'root';
	if (cert.isCA) return 'intermediate';
	return 'leaf';
}

/**
 * Everything beyond the signature that RFC 5280 path validation would reject,
 * minus the trust anchor (there is none here). `links[i + 1]` is the issuer
 * of `links[i]`.
 */
function findProblems(links: ChainLink[]): ChainProblem[] {
	const problems: ChainProblem[] = [];
	const add = (index: number, kind: ChainProblemKind, message: string) =>
		problems.push({ index, kind, message });

	links.forEach(({ certificate: cert, issuedByNext }, i) => {
		const n = i + 1;
		if (cert.validity !== 'valid') {
			const state =
				cert.validity === 'expired'
					? 'is expired'
					: cert.validity === 'not-yet-valid'
						? 'is not yet valid'
						: 'has validity dates that cannot be read';
			add(i, 'validity', `Certificate #${n} ${state}.`);
		}

		const next = links[i + 1]?.certificate;
		if (!next) return;
		if (issuedByNext === false) {
			add(
				i,
				'signature',
				`The signature of certificate #${n} does not verify with the key of #${n + 1}.`
			);
		}
		if (cert.issuer !== next.subject) {
			add(
				i,
				'name-mismatch',
				`The issuer of certificate #${n} does not match the subject of #${n + 1}.`
			);
		}
		if (!next.isCA) {
			add(i, 'issuer-not-ca', `Certificate #${n + 1} is not a CA, so it may not issue #${n}.`);
		}
		const hasKeyUsage = next.extensions.some((e) => e.oid === OID_KEY_USAGE);
		if (hasKeyUsage && !next.keyUsage.includes('keyCertSign')) {
			add(
				i,
				'issuer-key-usage',
				`Certificate #${n + 1} has no keyCertSign key usage, so it may not issue #${n}.`
			);
		}
	});

	// pathLenConstraint caps the non-self-issued intermediates below a CA,
	// not counting the first certificate (the end of the path).
	links.forEach(({ certificate: cert }, j) => {
		const max = cert.basicConstraints?.pathLength;
		if (!cert.isCA || max === undefined) return;
		const below = links
			.slice(1, j)
			.filter((l) => l.certificate.subject !== l.certificate.issuer).length;
		if (below > max) {
			add(
				j,
				'path-length',
				`Certificate #${j + 1} allows ${max} intermediate CA(s) below it, but ${below} follow.`
			);
		}
	});

	const lastIndex = links.length - 1;
	const last = links[lastIndex].certificate;
	if (last.subject === last.issuer && !last.isSelfSigned) {
		add(
			lastIndex,
			'self-signature',
			`Certificate #${lastIndex + 1} names itself as issuer but its signature does not verify with its own key.`
		);
	}
	if (!last.isCA) {
		add(lastIndex, 'last-not-ca', `Certificate #${lastIndex + 1} ends the chain but is not a CA.`);
	}

	return problems.sort((a, b) => a.index - b.index);
}

/**
 * Decode every certificate block of a (possibly concatenated) PEM string and
 * report the chain in pasted order with cryptographically verified linkage.
 */
export async function decodeChain(pem: string): Promise<DecodedChain> {
	assertInputSize(pem);
	// A TRUSTED CERTIFICATE is read as its certificate; anything else the paste
	// carries is counted, so the page can say what the chain does not cover.
	const blocks = splitBlocks(pem)
		.filter((b) => isCertificateLabel(b.type))
		.map((b) => ({ ...b, pem: certificatePem(b) }));
	const ignored = unreadBlocks(pem, blocks.length);
	if (blocks.length === 0) {
		throw new Error('No PEM CERTIFICATE block was found in the input.');
	}

	const crypto = (globalThis as { crypto?: Crypto }).crypto;
	if (!crypto?.subtle) throw new Error('The Web Crypto API is not available in this environment.');
	cryptoProvider.set(crypto);

	const x509 = blocks.map((b) => new X509Certificate(pemToX509Der(b.pem)));
	const decoded = await Promise.all(blocks.map((b) => decodeCertificate(b.pem)));

	const links: ChainLink[] = await Promise.all(
		decoded.map(async (certificate, index) => {
			const next = x509[index + 1];
			return {
				index,
				certificate,
				role: classifyRole(certificate),
				issuedByNext: next ? await isSignedBy(x509[index], next) : null
			};
		})
	);

	// The last certificate's self-signature is checked by decodeCertificate.
	const problems = findProblems(links);
	const consistent = problems.length === 0;

	return {
		links,
		problems,
		consistent,
		complete: consistent && links[links.length - 1].role === 'root',
		ignored
	};
}
