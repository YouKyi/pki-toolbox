/**
 * Regression tests for the `@peculiar/x509` PEM sniffing hang: handed a
 * string, its constructors run a backtracking regex that a few hundred hostile
 * characters turn into seconds or minutes of a frozen tab. The decoders now
 * hand them DER bytes from `pemToX509Der` only, so hostile text must be
 * rejected quickly and the shipped samples must still decode.
 */
import { describe, it, expect } from 'vitest';
import { pemToX509Der, pemToDer, MAX_INPUT_BYTES } from '#lib/pki/pem.js';
import { decodeCertificate, decodeCsr } from '#lib/pki/parse.js';
import { decodeCrl } from '#lib/pki/crl.js';
import { decodeChain } from '#lib/pki/chain.js';
import { importCa, issueCertificate } from '#lib/pki/sign.js';
import { generateSelfSigned } from '#lib/pki/generate.js';
import { expectLinearGrowth } from './linear';
import { ISRG_ROOT_X1, TEST_CSR, TEST_CRL, TEST_CHAIN } from '../fixtures/certs';

/** Exponential case: RFC 1421 header-like lines with no END marker. */
const HEADERS = '-----BEGIN CERTIFICATE-----\nA: b\n' + ' c: d\n'.repeat(40) + 'xx';
/** Quadratic case: BEGIN tokens repeated on one line. */
const BEGINS = '-----BEGIN '.repeat(20000);
const HOSTILE = [HEADERS, BEGINS, btoa(HEADERS), btoa(BEGINS)];

async function rejects(run: () => unknown, message: RegExp): Promise<void> {
	await expect((async () => run())()).rejects.toThrowError(message);
}

function armoured(body: string): string {
	return `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`;
}

describe('pemToX509Der', () => {
	it('decodes an armoured block or bare base64 to the same DER', () => {
		const der = pemToX509Der(ISRG_ROOT_X1);
		expect(new Uint8Array(der as Uint8Array)[0]).toBe(0x30);
		const bare = ISRG_ROOT_X1.replace(/-----[A-Z ]+-----/g, '');
		expect(pemToX509Der(bare)).toEqual(der);
	});

	it('takes the first armoured block', () => {
		expect(pemToX509Der(TEST_CHAIN)).toEqual(pemToDer(TEST_CHAIN.split('-----END')[0]));
	});

	it('rejects bytes that are not a DER SEQUENCE (hex, base64 of text)', () => {
		// 64 bytes keep the hex a multiple of 4 characters, so it parses as base64.
		const hex = Buffer.from(pemToDer(ISRG_ROOT_X1).subarray(0, 64)).toString('hex');
		expect(() => pemToX509Der(hex)).toThrowError(/not DER/);
		expect(() => pemToX509Der(btoa('hello world!'))).toThrowError(/not DER/);
	});

	it('rejects base64url and RFC 1421 header lines as invalid base64', () => {
		expect(() => pemToX509Der('MII-_w')).toThrowError(/not valid base64/);
		expect(() => pemToX509Der(armoured('Proc-Type: 4,ENCRYPTED\n\nMIIB'))).toThrowError(
			/not valid base64/
		);
	});

	it('enforces the size cap', () => {
		expect(() => pemToX509Der('A'.repeat(MAX_INPUT_BYTES + 1))).toThrowError(/too large/);
	});
});

describe('hostile text is rejected', () => {
	it('keeps rejection linear at the DER boundary shared by all decoders', () => {
		const factor = 16;
		const small = BEGINS.slice(0, BEGINS.length / factor);
		expectLinearGrowth(armoured(small), armoured(BEGINS), factor, (input) => {
			expect(() => pemToX509Der(input)).toThrow(/not valid base64/);
		});
	});

	it.each(HOSTILE.map((text, i) => [i, text]))('decodeCertificate #%i', async (_i, text) => {
		await rejects(() => decodeCertificate(text), /does not look like an X\.509 cert/);
	});

	it.each(HOSTILE.map((text, i) => [i, text]))('decodeCsr #%i', async (_i, text) => {
		await rejects(() => decodeCsr(text), /does not look like a PKCS#10 request/);
	});

	it.each(HOSTILE.map((text, i) => [i, text]))('decodeCrl #%i', async (_i, text) => {
		await rejects(() => decodeCrl(text), /does not look like an X\.509 CRL/);
	});

	it.each(HOSTILE.map((text, i) => [i, text]))('decodeChain block body #%i', async (_i, text) => {
		await rejects(() => decodeChain(armoured(text)), /not valid base64|not DER/);
	});

	it('importCa and the CSR path of issueCertificate', async () => {
		const pems = await generateSelfSigned({
			commonName: 'sniff.test CA',
			keyAlgorithm: 'ec-p256',
			validityDays: 30,
			sans: [],
			isCa: true
		});
		const ca = await importCa(pems.certificatePem, pems.privateKeyPem);
		for (const text of HOSTILE) {
			await rejects(() => importCa(text, pems.privateKeyPem), /CA certificate could not be parsed/);
			await rejects(
				() =>
					issueCertificate(ca, {
						commonName: 'leaf.sniff.test',
						validityDays: 30,
						sans: [],
						isCa: false,
						subject: { kind: 'csr', csrPem: text }
					}),
				/does not look like a PKCS#10 request/
			);
		}
	});

	it('caps the size of every sign.ts input', async () => {
		const huge = 'A'.repeat(MAX_INPUT_BYTES + 1);
		await expect(importCa(ISRG_ROOT_X1, huge)).rejects.toThrowError(/too large/);
		const pems = await generateSelfSigned({
			commonName: 'sniff.test CA',
			keyAlgorithm: 'ec-p256',
			validityDays: 30,
			sans: [],
			isCa: true
		});
		const ca = await importCa(pems.certificatePem, pems.privateKeyPem);
		await expect(
			issueCertificate(ca, {
				commonName: 'leaf.sniff.test',
				validityDays: 30,
				sans: [],
				isCa: false,
				subject: { kind: 'csr', csrPem: huge }
			})
		).rejects.toThrowError(/^The input is too large/);
	});
});

describe('shipped samples still decode', () => {
	it('certificate, CSR, CRL and chain', async () => {
		expect((await decodeCertificate(ISRG_ROOT_X1)).subject).toContain('ISRG Root X1');
		expect((await decodeCsr(TEST_CSR)).kind).toBe('csr');
		expect(decodeCrl(TEST_CRL).kind).toBe('crl');
		expect((await decodeChain(TEST_CHAIN)).links).toHaveLength(3);
	});
});
