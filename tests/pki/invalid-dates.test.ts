/**
 * Regression tests for validity that failed open on unusable dates.
 *
 * asn1js turns a GeneralizedTime such as `20500101000000.5e999Z` (a fraction
 * that parses to Infinity) into an Invalid Date without throwing. Every
 * comparison against an Invalid Date is false, so the certificate used to read
 * as 'valid' with a NaN day count, and a CRL as current. The fixtures below
 * patch the time TLV of a dummy-key artefact and re-sign it, so the signature
 * stays good and only the date is hostile.
 */
import { describe, it, expect } from 'vitest';
import '@abraham/reflection';
import * as x509 from '@peculiar/x509';
import * as asn1js from 'asn1js';
import { decodeCertificate } from '#lib/pki/parse.js';
import { decodeCrl } from '#lib/pki/crl.js';
import { crlFreshness } from '#lib/pki/crl-freshness.js';
import { decodeChain } from '#lib/pki/chain.js';
import { importCa, issueCertificate } from '#lib/pki/sign.js';
import { formatDate, isoDate, isValidDate } from '#lib/pki/format.js';
import { derToPem } from '#lib/pki/pem.js';

x509.cryptoProvider.set(crypto);

const SIGN = { name: 'ECDSA', hash: 'SHA-256' } as const;
const INFINITE = '20500101000000.5e999Z';

type Time = { gen: string } | { utc: string };

const cat = (...parts: Uint8Array[]) => {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
	}
	return out;
};
const lenBytes = (n: number) => {
	if (n < 128) return Uint8Array.of(n);
	const b: number[] = [];
	for (let x = n; x > 0; x = Math.floor(x / 256)) b.unshift(x & 255);
	return Uint8Array.of(0x80 | b.length, ...b);
};
const tlv = (tag: number, content: Uint8Array) =>
	cat(Uint8Array.of(tag), lenBytes(content.length), content);
const timeTlv = (t: Time) =>
	'gen' in t
		? tlv(0x18, new TextEncoder().encode(t.gen))
		: tlv(0x17, new TextEncoder().encode(t.utc));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Block = any;
const raw = (b: Block) => new Uint8Array(b.valueBeforeDecodeView);
const isTime = (b: Block) => b.idBlock.tagClass === 1 && [23, 24].includes(b.idBlock.tagNumber);

/** WebCrypto ECDSA signatures are r||s; X.509 wants a DER SEQUENCE of two INTEGERs. */
function p1363ToDer(sig: Uint8Array) {
	const int = (b: Uint8Array) => {
		let i = 0;
		while (i < b.length - 1 && b[i] === 0) i++;
		let v = b.slice(i);
		if (v[0] & 0x80) v = cat(Uint8Array.of(0), v);
		return tlv(0x02, v);
	};
	const half = sig.length / 2;
	return tlv(0x30, cat(int(sig.slice(0, half)), int(sig.slice(half))));
}

/** Rebuild a signed object around `replace(tbsChildren)` and sign it again. */
async function resign(der: Uint8Array, key: CryptoKey, replace: (kids: Block[]) => Uint8Array[]) {
	const top = asn1js.fromBER(der).result as Block;
	const [tbs, alg] = top.valueBlock.value;
	const newTbs = tlv(0x30, cat(...replace(tbs.valueBlock.value)));
	const sig = new Uint8Array(await crypto.subtle.sign(SIGN, key, newTbs));
	return tlv(0x30, cat(newTbs, raw(alg), tlv(0x03, cat(Uint8Array.of(0), p1363ToDer(sig)))));
}

/** Replace a certificate's Validity with raw times. */
function patchCertTimes(der: Uint8Array, key: CryptoKey, nb: Time, na: Time) {
	return resign(der, key, (kids) =>
		kids.map((k) =>
			k.idBlock.tagNumber === 16 && k.valueBlock.value.length === 2 && isTime(k.valueBlock.value[0])
				? tlv(0x30, cat(timeTlv(nb), timeTlv(na)))
				: raw(k)
		)
	);
}

/** Replace a CRL's thisUpdate (first time) or nextUpdate (second time). */
function patchCrlTime(der: Uint8Array, key: CryptoKey, which: 0 | 1, t: Time) {
	let seen = 0;
	return resign(der, key, (kids) =>
		kids.map((k) => (isTime(k) && seen++ === which ? timeTlv(t) : raw(k)))
	);
}

const newKeys = () =>
	crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
		'sign',
		'verify'
	]) as Promise<CryptoKeyPair>;

async function makeCert(
	keys: CryptoKeyPair,
	opts: { subject?: string; issuer?: string; signKey?: CryptoKey; ca?: boolean } = {}
) {
	const subject = opts.subject ?? 'CN=dummy.example.test';
	const cert = await x509.X509CertificateGenerator.create({
		serialNumber: '01',
		subject,
		issuer: opts.issuer ?? subject,
		notBefore: new Date('2024-01-01T00:00:00Z'),
		notAfter: new Date('2049-01-01T00:00:00Z'),
		signingAlgorithm: SIGN,
		publicKey: keys.publicKey,
		signingKey: opts.signKey ?? keys.privateKey,
		extensions: opts.ca ? [new x509.BasicConstraintsExtension(true, undefined, true)] : []
	});
	return new Uint8Array(cert.rawData);
}

const pem = (der: Uint8Array) => derToPem(der, 'CERTIFICATE');
const NB = { utc: '240101000000Z' };
const NA = { gen: '20490101000000Z' };

describe('certificate validity on an unusable date', () => {
	it.each([
		['notBefore', { gen: INFINITE }, NA],
		['notAfter', NB, { gen: INFINITE }]
	] as const)('reports %s as invalid, never valid', async (_, nb, na) => {
		const keys = await newKeys();
		const der = await patchCertTimes(await makeCert(keys), keys.privateKey, nb, na);
		const cert = await decodeCertificate(pem(der));
		expect(cert.validity).toBe('invalid');
		expect(cert.daysUntilExpiry).toBeNull();
		expect(() => formatDate(cert.notBefore) + formatDate(cert.notAfter)).not.toThrow();
		expect(isoDate(cert.notAfter) === undefined || isoDate(cert.notBefore) === undefined).toBe(
			true
		);
	});

	it('still reads a well formed patched certificate as valid', async () => {
		const keys = await newKeys();
		const der = await patchCertTimes(await makeCert(keys), keys.privateKey, NB, NA);
		const cert = await decodeCertificate(pem(der));
		expect(cert.validity).toBe('valid');
		expect(cert.daysUntilExpiry).toBeGreaterThan(0);
	});

	it('flags the link of a chain that carries one', async () => {
		const rootKeys = await newKeys();
		const leafKeys = await newKeys();
		const root = await makeCert(rootKeys, { subject: 'CN=Dummy Root', ca: true });
		const leaf = await makeCert(leafKeys, {
			subject: 'CN=leaf.example.test',
			issuer: 'CN=Dummy Root',
			signKey: rootKeys.privateKey
		});
		const bad = await patchCertTimes(leaf, rootKeys.privateKey, NB, { gen: INFINITE });
		const chain = await decodeChain(pem(bad) + pem(root));
		expect(chain.links[0].certificate.validity).toBe('invalid');
		expect(chain.links[0].certificate.daysUntilExpiry).toBeNull();
		expect(chain.links[1].certificate.validity).toBe('valid');
		expect(chain.consistent).toBe(false);
		expect(chain.problems).toContainEqual({
			index: 0,
			kind: 'validity',
			message: 'Certificate #1 has validity dates that cannot be read.'
		});
	});
});

describe('CRL times on an unusable date', () => {
	async function crlWith(which: 0 | 1 | null) {
		const keys = await newKeys();
		const crl = await x509.X509CrlGenerator.create({
			issuer: 'CN=Dummy CRL Issuer',
			thisUpdate: new Date('2024-01-01T00:00:00Z'),
			nextUpdate: new Date('2049-01-01T00:00:00Z'),
			entries: [{ serialNumber: '01', revocationDate: new Date('2024-01-02T00:00:00Z') }],
			signingAlgorithm: SIGN,
			signingKey: keys.privateKey
		});
		const der = new Uint8Array(crl.rawData);
		const out =
			which === null ? der : await patchCrlTime(der, keys.privateKey, which, { gen: INFINITE });
		return decodeCrl(derToPem(out, 'X509 CRL'));
	}

	it('lists an unusable thisUpdate', async () => {
		const crl = await crlWith(0);
		expect(crl.unusableDates).toEqual(['thisUpdate']);
		expect(isoDate(crl.thisUpdate)).toBeUndefined();
	});

	it('lists an unusable nextUpdate', async () => {
		const crl = await crlWith(1);
		expect(crl.unusableDates).toEqual(['nextUpdate']);
		expect(isoDate(crl.nextUpdate)).toBeUndefined();
		expect(formatDate(crl.nextUpdate as Date)).toBe('Invalid date');
		expect(crlFreshness(crl, new Date())).toEqual({ note: 'unreadable', overdue: false });
	});

	it('lists nothing for well formed times', async () => {
		expect((await crlWith(null)).unusableDates).toEqual([]);
	});
});

describe('issuing under a CA with an unusable notAfter', () => {
	it('warns instead of staying silent', async () => {
		const keys = await newKeys();
		const ca = await makeCert(keys, { subject: 'CN=Dummy CA', ca: true });
		const bad = await patchCertTimes(ca, keys.privateKey, NB, { gen: INFINITE });
		const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', keys.privateKey));
		const ctx = await importCa(pem(bad), derToPem(pkcs8, 'PRIVATE KEY'));
		expect(ctx.warnings.some((w) => /validity dates cannot be read/i.test(w))).toBe(true);
		const issued = await issueCertificate(ctx, {
			commonName: 'leaf.example.test',
			validityDays: 30,
			sans: [],
			isCa: false,
			subject: { kind: 'generate', keyAlgorithm: 'ec-p256' }
		});
		expect(issued.warnings.some((w) => /expiry date cannot be read/i.test(w))).toBe(true);
	});
});

describe('isValidDate / isoDate', () => {
	it('accepts a real date only', () => {
		expect(isValidDate(new Date(0))).toBe(true);
		expect(isValidDate(new Date(NaN))).toBe(false);
		expect(isValidDate(null)).toBe(false);
		expect(isValidDate(undefined)).toBe(false);
	});

	it('never throws on an Invalid Date', () => {
		expect(isoDate(new Date('2024-01-02T03:04:05Z'))).toBe('2024-01-02T03:04:05.000Z');
		expect(isoDate(new Date(NaN))).toBeUndefined();
		expect(isoDate(null)).toBeUndefined();
	});
});
