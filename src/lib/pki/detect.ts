/**
 * What is this thing, and which tool reads it.
 *
 * The parsing layer has always known the answer: a PEM label states the
 * artefact outright, and a DER blob announces itself in its first bytes. The
 * interface simply never used that knowledge, so pasting a CRL into the
 * certificate decoder produced a parse error about a certificate the reader
 * never claimed to have. Pure functions, no DOM, no crypto.
 */
import { base64ToBytes, isCertificateLabel, pemToDer, splitBlocks, type PemBlock } from './pem';

export type ArtefactKind =
	| 'certificate'
	| 'chain'
	| 'csr'
	| 'crl'
	| 'pkcs7'
	| 'pkcs12'
	| 'private-key'
	| 'encrypted-private-key'
	| 'public-key'
	| 'der';

export type Detected = {
	kind: ArtefactKind;
	/** How to name it mid-sentence, e.g. "a certificate revocation list". */
	label: string;
	/** The tool that reads it, or null when no tool should: a private key. */
	slug: string | null;
};

const BY_KIND: Record<ArtefactKind, { label: string; slug: string | null }> = {
	certificate: { label: 'an X.509 certificate', slug: 'decode-certificate' },
	chain: { label: 'a certificate chain', slug: 'decode-chain' },
	csr: { label: 'a PKCS#10 signing request', slug: 'decode-csr' },
	crl: { label: 'a certificate revocation list', slug: 'decode-crl' },
	pkcs7: { label: 'a PKCS#7 bundle', slug: 'decode-pkcs7' },
	pkcs12: { label: 'a PKCS#12 keystore', slug: 'decode-pkcs12' },
	// No tool reads a private key, and none should: the product never asks for
	// one except to sign with it, where the page says so itself.
	'private-key': { label: 'a private key', slug: null },
	'encrypted-private-key': { label: 'an encrypted private key', slug: null },
	'public-key': { label: 'a bare public key', slug: 'asn1-viewer' },
	der: { label: 'a DER structure this tool does not recognise', slug: 'asn1-viewer' }
};

/** PEM labels, as OpenSSL and everything downstream of it write them. */
const BY_LABEL: Record<string, ArtefactKind> = {
	'CERTIFICATE REQUEST': 'csr',
	'NEW CERTIFICATE REQUEST': 'csr',
	'X509 CRL': 'crl',
	PKCS7: 'pkcs7',
	CMS: 'pkcs7',
	'PRIVATE KEY': 'private-key',
	'RSA PRIVATE KEY': 'private-key',
	'EC PRIVATE KEY': 'private-key',
	'DSA PRIVATE KEY': 'private-key',
	'OPENSSH PRIVATE KEY': 'private-key',
	'ENCRYPTED PRIVATE KEY': 'encrypted-private-key',
	'PUBLIC KEY': 'public-key',
	'RSA PUBLIC KEY': 'public-key'
};

/** The artefact a PEM label names; certificates by the predicate every tool shares. */
function kindOfLabel(type: string): ArtefactKind | undefined {
	return isCertificateLabel(type) ? 'certificate' : BY_LABEL[type.toUpperCase()];
}

/**
 * The other tools that read the same artefact, in the order a reader is likely
 * to want them. Only tools that will actually parse it: sending a CRL to the
 * fingerprint tool, which decodes certificates, would trade one dead end for
 * another. The ASN.1 viewer takes anything, so it closes every list.
 */
export const RELATED: Record<ArtefactKind, string[]> = {
	certificate: [
		'decode-certificate',
		'fingerprint',
		'format-convert',
		'decode-chain',
		'asn1-viewer'
	],
	chain: ['decode-chain', 'decode-certificate', 'asn1-viewer'],
	csr: ['decode-csr', 'asn1-viewer'],
	crl: ['decode-crl', 'asn1-viewer'],
	pkcs7: ['decode-pkcs7', 'format-convert', 'asn1-viewer'],
	pkcs12: ['decode-pkcs12', 'asn1-viewer'],
	// A key goes nowhere, on purpose: no tool reads one, and the box that holds
	// one covers it rather than offering it a trip.
	'private-key': [],
	'encrypted-private-key': [],
	'public-key': ['asn1-viewer'],
	der: ['asn1-viewer']
};

/**
 * A PKCS#12 file is a `SEQUENCE { INTEGER 3, … }`, and nothing else this
 * product handles starts that way. Cheap enough to run on every drop, which is
 * the point: a `.p12` dropped on the certificate decoder used to be armoured
 * as a certificate and then failed deep in the ASN.1 parser.
 */
export function isPkcs12(bytes: Uint8Array): boolean {
	if (bytes[0] !== 0x30) return false;
	const first = bytes[1];
	// Definite long form: the low bits count the length bytes that follow.
	const header = first > 0x80 ? 2 + (first & 0x7f) : 2;
	return bytes[header] === 0x02 && bytes[header + 1] === 0x01 && bytes[header + 2] === 0x03;
}

type KeyKind = 'private-key' | 'encrypted-private-key';
type Tlv = { tag: number; start: number; end: number };

/**
 * Any armour that calls itself a private key, in any case, complete or not:
 * `ED25519 PRIVATE KEY`, `PGP PRIVATE KEY BLOCK`, a lowercase label, a BEGIN
 * whose END never came, a block nested where the strict grammar of
 * `splitBlocks` does not look. For covering a key, a marker is enough; nothing
 * is decoded from it. The label cannot hold a dash or a line break, so each
 * attempt stops at the next one and the scan stays linear.
 */
const KEY_MARKER = /-----BEGIN ([^-\r\n]*)PRIVATE KEY/i;

function markerKind(label: string): KeyKind {
	return /ENCRYPTED/i.test(label) ? 'encrypted-private-key' : 'private-key';
}

/**
 * One DER header, definite lengths only. Nothing this file looks for uses an
 * indefinite length, a high tag number or a length past four bytes, so any of
 * those simply means "not a key".
 */
function readTlv(bytes: Uint8Array, offset: number): Tlv | null {
	if (offset + 2 > bytes.length) return null;
	const tag = bytes[offset];
	if ((tag & 0x1f) === 0x1f) return null;
	let length = bytes[offset + 1];
	let start = offset + 2;
	if (length & 0x80) {
		const count = length & 0x7f;
		if (count === 0 || count > 4 || start + count > bytes.length) return null;
		length = 0;
		for (let i = 0; i < count; i++) length = length * 256 + bytes[start + i];
		start += count;
	}
	const end = start + length;
	return end <= bytes.length ? { tag, start, end } : null;
}

/**
 * The top-level fields of a SEQUENCE, and only those: a key is recognised by
 * its outline, so a multi-megabyte CRL costs a handful of header reads, not a
 * parse. More than ten fields is already something else.
 */
function fieldsOf(bytes: Uint8Array): Tlv[] | null {
	const outer = readTlv(bytes, 0);
	if (!outer || outer.tag !== 0x30 || outer.end !== bytes.length) return null;
	const fields: Tlv[] = [];
	for (let at = outer.start; at < outer.end;) {
		const field = readTlv(bytes, at);
		if (!field || fields.length === 10) return null;
		fields.push(field);
		at = field.end;
	}
	return fields;
}

/**
 * The private-key structures OpenSSL, WebCrypto and every keystore write, told
 * apart from everything else this product reads by their first fields:
 *
 * - PKCS#8 `{ INTEGER 0|1, AlgorithmIdentifier, OCTET STRING, … }`
 * - EncryptedPrivateKeyInfo `{ AlgorithmIdentifier, OCTET STRING }`
 * - SEC1 `{ INTEGER 1, OCTET STRING, [0]?, [1]? }`
 * - PKCS#1 `{ INTEGER 0|1, INTEGER × 8, … }`
 *
 * A certificate, CSR or CRL opens on a SEQUENCE and ends on a BIT STRING, a
 * public key ends on a BIT STRING, a PKCS#7 opens on an OID and a PKCS#12 on
 * INTEGER 3: none of them fits. A bare DigestInfo would read as an encrypted
 * key, which only ever covers it.
 */
function derKeyKind(bytes: Uint8Array): KeyKind | null {
	const fields = fieldsOf(bytes);
	if (!fields || fields.length < 2) return null;
	const [first, second, third] = fields;
	const isAlgorithm = (field: Tlv) => {
		if (field.tag !== 0x30) return false;
		const oid = readTlv(bytes, field.start);
		return oid?.tag === 0x06 && oid.end <= field.end;
	};
	if (fields.length === 2 && isAlgorithm(first) && second.tag === 0x04) {
		return 'encrypted-private-key';
	}
	const version = first.tag === 0x02 && first.end - first.start === 1 ? bytes[first.start] : -1;
	if (version !== 0 && version !== 1) return null;
	if (isAlgorithm(second) && third?.tag === 0x04) return 'private-key';
	const optional = fields.slice(2).every((field) => field.tag === 0xa0 || field.tag === 0xa1);
	if (version === 1 && second.tag === 0x04 && optional) return 'private-key';
	if (fields.length >= 9 && fields.slice(0, 9).every((field) => field.tag === 0x02)) {
		return 'private-key';
	}
	return null;
}

/**
 * A key in raw bytes: DER, or the text of a PEM file that was base64-encoded
 * once more, which is what a dropped key file with a byte-order mark used to
 * become. Every DER artefact opens on 0x30, so the text read never runs on one.
 */
function bytesKeyKind(bytes: Uint8Array): KeyKind | null {
	if (bytes[0] === 0x30) return derKeyKind(bytes);
	const marker = KEY_MARKER.exec(new TextDecoder().decode(bytes));
	return marker ? markerKind(marker[1]) : null;
}

/**
 * A block is key material by its label, by a key's armour nested inside it, or
 * by its body whatever the label says.
 */
function blockKeyKind(block: PemBlock): KeyKind | null {
	const marker = KEY_MARKER.exec(block.pem);
	if (marker) return markerKind(marker[1]);
	try {
		return bytesKeyKind(pemToDer(block.pem));
	} catch {
		return null;
	}
}

/** Detect from raw bytes: a dropped file, or the body of a PEM block. */
export function detectBytes(bytes: Uint8Array): Detected | null {
	if (bytes.length < 4) return null;
	if (isPkcs12(bytes)) return { kind: 'pkcs12', ...BY_KIND.pkcs12 };
	const key = bytesKeyKind(bytes);
	if (key) return { kind: key, ...BY_KIND[key] };
	if (bytes[0] === 0x30) return { kind: 'der', ...BY_KIND.der };
	return null;
}

/**
 * Detect from what sits in an input box: armoured text, or a bare base64 blob
 * as the keystore tool accepts.
 */
export function detectArtefact(input: string): Detected | null {
	const text = input.trim();
	if (!text) return null;

	const blocks = splitBlocks(text);
	if (blocks.length) {
		const kinds = blocks
			.map((block) => blockKeyKind(block) ?? kindOfLabel(block.type))
			.filter((kind): kind is ArtefactKind => Boolean(kind));
		if (!kinds.length) return detectPrivateKey(text);

		/**
		 * A server bundle is a private key followed by its certificate, and that
		 * is what `openssl` writes and what a reader pastes. The key opens
		 * nothing here, so it never decides where the paste goes: the artefact
		 * beside it does. When the paste is nothing but keys, the key answers,
		 * and the answer is that no tool reads it.
		 */
		const routable = kinds.filter((kind) => BY_KIND[kind].slug !== null);
		if (!routable.length) return { kind: kinds[0], ...BY_KIND[kinds[0]] };

		const kind = routable[0];
		if (kind === 'certificate') {
			if (kinds.filter((k) => k === 'certificate').length > 1) {
				return { kind: 'chain', ...BY_KIND.chain };
			}
			// A keystore armoured as a certificate is what a dropped `.p12` used to
			// become, so the bytes get the last word over the label.
			const first = blocks.find(
				(block) => !blockKeyKind(block) && kindOfLabel(block.type) === 'certificate'
			);
			try {
				const bytes = base64ToBytes(
					// `first` exists: a certificate block is what made `kind` a certificate.
					/* v8 ignore next -- @preserve */
					(first?.pem ?? '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
				);
				if (isPkcs12(bytes)) return { kind: 'pkcs12', ...BY_KIND.pkcs12 };
			} catch {
				/* not base64 at all: the label stays the best answer */
			}
		}
		return { kind, ...BY_KIND[kind] };
	}

	try {
		return detectBytes(base64ToBytes(text));
	} catch {
		// Not base64 either, but a key marker the block grammar did not take is
		// still a key.
		return detectPrivateKey(text);
	}
}

/**
 * The private key in a paste, whatever else travels with it.
 *
 * Routing asks "where does this go", and a key never decides that. Covering
 * key material asks a different question, "is one in this box", and the answer
 * has to stay yes for a bundle whose certificate is what gets routed. One
 * predicate each: the box would otherwise uncover a key the moment a
 * certificate was pasted under it.
 */
export function detectPrivateKey(input: string): Detected | null {
	const marker = KEY_MARKER.exec(input);
	const blocks = splitBlocks(input);
	let key: KeyKind | null = marker ? markerKind(marker[1]) : null;
	for (const block of blocks) key ??= blockKeyKind(block);
	if (!key && !blocks.length) {
		try {
			key = bytesKeyKind(base64ToBytes(input));
		} catch {
			/* neither armour nor base64: nothing to cover */
		}
	}
	return key ? { kind: key, ...BY_KIND[key] } : null;
}

/**
 * Remove private-key blocks before handing an artefact to another tool,
 * whatever their label claims. A server bundle can still carry its certificate
 * or CSR, but the key never follows it to a generic decoder or converter. Only
 * complete blocks are kept, so a key the block grammar does not take (a
 * lowercase label, a BEGIN with no END) stays behind with the loose text.
 */
export function stripPrivateKeyBlocks(input: string): string {
	if (!detectPrivateKey(input)) return input;
	return splitBlocks(input)
		.filter((block) => !blockKeyKind(block))
		.map((block) => block.pem)
		.join('\n');
}
