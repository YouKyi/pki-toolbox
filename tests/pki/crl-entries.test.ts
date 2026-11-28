import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { decodeCrl } from '#lib/pki/crl.js';
import { TEST_CRL } from '../fixtures/certs';

// Hand-encoded DER: @peculiar/x509's generator always writes nextUpdate, and
// the CRLs under test are exactly the ones that omit it.
const len = (n: number) => (n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]);
const tlv = (tag: number, ...parts: Buffer[]) => {
	const c = Buffer.concat(parts);
	return Buffer.concat([Buffer.from([tag, ...len(c.length)]), c]);
};
const SEQ = (...p: Buffer[]) => tlv(0x30, ...p);
const oid = (bytes: number[]) => tlv(0x06, Buffer.from(bytes));
const int = (hex: string) => tlv(0x02, Buffer.from(hex, 'hex'));
const utc = (s: string) => tlv(0x17, Buffer.from(s, 'ascii'));
const ecdsaSha256 = SEQ(oid([0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02]));
const issuer = SEQ(
	tlv(0x31, SEQ(oid([0x55, 0x04, 0x03]), tlv(0x13, Buffer.from('Dummy CRL Issuer'))))
);
const reasonExt = (code: number) =>
	SEQ(SEQ(oid([0x55, 0x1d, 0x15]), tlv(0x04, tlv(0x0a, Buffer.from([code])))));
const crlNumberExt = SEQ(oid([0x55, 0x1d, 0x14]), tlv(0x04, int('07')));
const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });

const REVOKED = [
	SEQ(int('0a'), utc('240102030405Z'), reasonExt(1)),
	SEQ(int('0badc0de'), utc('240203040506Z')),
	SEQ(int('00ffeeddccbbaa99'), utc('240304050607Z'), reasonExt(5))
];

function buildCrl(opts: {
	version: boolean;
	nextUpdate: boolean;
	revoked: number;
	crlExt: boolean;
}): string {
	const parts: Buffer[] = [];
	if (opts.version) parts.push(int('01'));
	parts.push(ecdsaSha256, issuer, utc('240601000000Z'));
	if (opts.nextUpdate) parts.push(utc('340601000000Z'));
	if (opts.revoked) parts.push(SEQ(...REVOKED.slice(0, opts.revoked)));
	if (opts.crlExt) parts.push(tlv(0xa0, SEQ(crlNumberExt)));
	const tbs = SEQ(...parts);
	const sig = crypto.sign('sha256', tbs, privateKey);
	const der = SEQ(tbs, ecdsaSha256, tlv(0x03, Buffer.from([0]), sig));
	const b64 = der
		.toString('base64')
		.match(/.{1,64}/g)!
		.join('\n');
	return `-----BEGIN X509 CRL-----\n${b64}\n-----END X509 CRL-----\n`;
}

describe('decodeCrl revoked entry cross-check', () => {
	const cases = [0, 1, 3].flatMap((revoked) =>
		[true, false].flatMap((nextUpdate) =>
			[true, false].map((version) => ({ revoked, nextUpdate, version, crlExt: version }))
		)
	);

	it.each(cases)('%o', (opts) => {
		const pem = buildCrl(opts);
		if (!opts.nextUpdate && opts.revoked > 0) {
			// asn1-schema binds the revokedCertificates SEQUENCE to nextUpdate and
			// drops every entry: refuse rather than show "0 revoked".
			expect(() => decodeCrl(pem)).toThrowError(
				new RegExp(`lists ${opts.revoked} revoked certificate`)
			);
			return;
		}
		const crl = decodeCrl(pem);
		expect(crl.entryCount).toBe(opts.revoked);
		expect(crl.nextUpdate === null).toBe(!opts.nextUpdate);
	});

	it('keeps the reason of each entry', () => {
		const crl = decodeCrl(buildCrl({ version: true, nextUpdate: true, revoked: 3, crlExt: false }));
		expect(crl.entries.map((e) => e.reason)).toEqual([
			'Key compromise',
			'None (not specified in the CRL)',
			'Cessation of operation'
		]);
	});

	it('does not misfire on the shipped sample CRL', () => {
		expect(decodeCrl(TEST_CRL).entryCount).toBe(1);
	});
});
