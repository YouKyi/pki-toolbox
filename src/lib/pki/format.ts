/**
 * Presentation helpers, turn raw parser output into human-readable strings.
 * Pure functions: no DOM, no crypto.
 */
import * as asn1js from 'asn1js';

/** Hex-encode bytes, lowercase, no separators. */
export function bytesToHex(data: ArrayBuffer | Uint8Array): string {
	const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
	if (typeof bytes.toHex === 'function') return bytes.toHex();
	let out = '';
	for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
	return out;
}

const ascii = new TextDecoder();

/** Group a hex string into uppercase colon-separated byte pairs (`AB:CD:…`). */
export function hexWithColons(hex: string): string {
	const clean = hex.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
	const padded = clean.length % 2 === 1 ? '0' + clean : clean;
	// Avoid allocating one substring per byte for multi-megabyte DER exports.
	const out = new Uint8Array((padded.length / 2) * 3);
	for (let i = 0, j = 0; i < padded.length; i += 2) {
		out[j++] = padded.charCodeAt(i);
		out[j++] = padded.charCodeAt(i + 1);
		out[j++] = 58; // :
	}
	return ascii.decode(out.subarray(0, -1));
}

/**
 * Format a certificate serial number (peculiar returns it as a hex string).
 *
 * Hex, and only hex. The decimal form used to trail it in the same cell, up to
 * forty digits of it, which doubled the height of the row and the width of the
 * CRL table's first column. Nobody reads a serial in decimal: it is compared
 * against `openssl x509 -serial`, a CA's index file or a CRL entry, and all
 * three speak hex.
 */
export function formatSerial(serial: string): string {
	return hexWithColons(serial);
}

/** Structured description of a public-key algorithm. */
export type KeyAlgorithmInfo = {
	/** Family name: `RSA`, `EC`, `EdDSA`, … */
	family: string;
	/** Modulus length in bits for RSA. */
	bits?: number;
	/** Named curve for EC keys. */
	curve?: string;
	/** Ready-to-display label. */
	label: string;
};

type LooseAlgorithm = {
	name?: string;
	modulusLength?: number;
	namedCurve?: string;
	hash?: { name?: string } | string;
};

/**
 * Bit length of the RSA modulus in a SubjectPublicKeyInfo, and whether its
 * INTEGER is minimally encoded. `undefined` when the SPKI is not RSA-shaped.
 *
 * The library's `modulusLength` counts the INTEGER's octets, leading zeros
 * included, so a 512-bit modulus padded to 257 octets reads as 2048 bits.
 * Counting from the first non-zero octet gives the real size.
 */
function rsaModulusInfo(spki: ArrayBuffer): { bits: number; minimal: boolean } | undefined {
	const root = asn1js.fromBER(spki).result;
	const key = root instanceof asn1js.Sequence ? root.valueBlock.value[1] : undefined;
	if (!(key instanceof asn1js.BitString)) return undefined;
	const rsa = asn1js.fromBER(key.valueBlock.valueHexView).result;
	const modulus = rsa instanceof asn1js.Sequence ? rsa.valueBlock.value[0] : undefined;
	if (!(modulus instanceof asn1js.Integer)) return undefined;
	const m = modulus.valueBlock.valueHexView;
	const i = m.findIndex((b) => b !== 0);
	if (i < 0) return undefined;
	const bits = (m.length - i) * 8 - (Math.clz32(m[i]) - 24);
	// DER allows a single 0x00, and only to keep a high first bit positive.
	const minimal = i === 0 || (i === 1 && m[1] >= 0x80);
	return { bits, minimal };
}

/**
 * Humanise a public-key algorithm object as exposed by `publicKey.algorithm`.
 * Pass the key's SubjectPublicKeyInfo (`publicKey.rawData`) to have an RSA
 * size recomputed from the modulus rather than taken from the library.
 */
export function humanKeyAlgorithm(algorithm: unknown, spki?: ArrayBuffer): KeyAlgorithmInfo {
	const algo = (algorithm ?? {}) as LooseAlgorithm;
	const name = algo.name ?? 'Unknown';

	if (/rsa/i.test(name)) {
		const info = spki ? rsaModulusInfo(spki) : undefined;
		const bits = info?.bits ?? algo.modulusLength;
		const label = bits ? `RSA ${bits}-bit` : 'RSA';
		// Padding is how a weak key passes for a strong one: say so wherever the
		// label is shown rather than silently printing the corrected size.
		return {
			family: 'RSA',
			bits,
			label: info && !info.minimal ? `${label} (non-minimal modulus encoding)` : label
		};
	}
	// Edwards-curve keys must be classified before the generic EC branch: their
	// `name` ("Ed25519"/"Ed448"/"EdDSA") is a distinct family, not RSA or EC.
	if (/ed(25519|448)/i.test(name)) {
		const curve = /448/.test(name) ? 'Ed448' : 'Ed25519';
		return { family: 'EdDSA', curve, label: curve };
	}
	if (/ec(dsa|dh)?$/i.test(name) || algo.namedCurve) {
		const curve = algo.namedCurve;
		return { family: 'EC', curve, label: curve ? `EC (${curve})` : 'EC' };
	}
	return { family: name, label: name };
}

/** Humanise a signature algorithm object as exposed by `signatureAlgorithm`. */
export function humanSignatureAlgorithm(algorithm: unknown): string {
	const algo = (algorithm ?? {}) as LooseAlgorithm;
	const name = algo.name ?? 'Unknown';
	const hash = typeof algo.hash === 'string' ? algo.hash : algo.hash?.name;

	if (/ed(25519|448)/i.test(name)) return name;
	if (!hash) return name;

	const family = /rsa-pss/i.test(name)
		? 'RSA-PSS'
		: /rsa/i.test(name)
			? 'RSA'
			: /ec(dsa)?/i.test(name)
				? 'ECDSA'
				: name;
	return `${hash} with ${family}`;
}

/**
 * True for a Date that holds a real instant. asn1js can decode a malformed
 * time into an Invalid Date without throwing, and every comparison against one
 * is false: a check such as `now > notAfter` then silently passes.
 */
export function isValidDate(date: Date | null | undefined): date is Date {
	return date instanceof Date && !Number.isNaN(date.getTime());
}

/** Format a date in a compact, locale-independent UTC form. */
export function formatDate(date: Date): string {
	if (!isValidDate(date)) return 'Invalid date';
	return date
		.toISOString()
		.replace('T', ' ')
		.replace(/\.\d+Z$/, ' UTC');
}

/** ISO 8601 form for a `datetime` attribute, or undefined where `toISOString()` would throw. */
export function isoDate(date: Date | null | undefined): string | undefined {
	return isValidDate(date) ? date.toISOString() : undefined;
}

/** Whole days between two dates (b − a), rounded down. */
export function daysBetween(a: Date, b: Date): number {
	return Math.floor((b.getTime() - a.getTime()) / 86_400_000);
}
