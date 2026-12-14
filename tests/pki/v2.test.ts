import { describe, it, expect, vi } from 'vitest';
import { decodeCrl } from '#lib/pki/crl.js';
import { decodePkcs7 } from '#lib/pki/pkcs7.js';
import { decodePkcs12 } from '#lib/pki/pkcs12.js';
import { parseAsn1 } from '#lib/pki/asn1.js';
import { convertArtefact, buildPkcs7 } from '#lib/pki/convert.js';
import { generateSelfSigned } from '#lib/pki/generate.js';
import { decodeCertificate } from '#lib/pki/parse.js';
import {
	TEST_CRL,
	TEST_PKCS7,
	TEST_PKCS12,
	TEST_PKCS12_PASSWORD,
	ISRG_ROOT_X2
} from '../fixtures/certs';

const PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\nMIIBVQIBADAN\n-----END PRIVATE KEY-----';

describe('decodeCrl', () => {
	it('decodes issuer, dates and revoked entries', () => {
		const crl = decodeCrl(TEST_CRL);
		expect(crl.issuer).toContain('pki-toolbox Test CA');
		expect(crl.signatureAlgorithm).toMatch(/ECDSA/);
		expect(crl.thisUpdate).toBeInstanceOf(Date);
		expect(crl.entryCount).toBe(1);
		expect(crl.entries[0].reason).toBe('Key compromise');
	});

	it('rejects input that is not a CRL with a meaningful message', () => {
		expect(() => decodeCrl('not a crl')).toThrowError(/X\.509 CRL/i);
	});
});

describe('decodePkcs7', () => {
	it('extracts every embedded certificate from a bundle', async () => {
		const p7 = await decodePkcs7(TEST_PKCS7);
		expect(p7.certificateCount).toBe(2);
		const subjects = p7.certificates.map((c) => c.subject).join(' | ');
		expect(subjects).toContain('demo.pki-toolbox.test');
		expect(subjects).toContain('pki-toolbox Test CA');
	});

	it('rejects input that is not a PKCS#7 bundle with a meaningful message', async () => {
		await expect(decodePkcs7('not a bundle')).rejects.toThrowError(/PKCS#7 bundle/i);
	});
});

describe('decodePkcs12', () => {
	it('opens the container with the correct password', async () => {
		const p12 = await decodePkcs12(TEST_PKCS12, TEST_PKCS12_PASSWORD);
		expect(p12.integrityVerified).toBe(true);
		expect(p12.certificateCount).toBe(2);
		expect(p12.keyCount).toBe(1);
	});

	it('rejects a wrong password with a meaningful message', async () => {
		await expect(decodePkcs12(TEST_PKCS12, 'wrong-password')).rejects.toThrowError(
			/password|integrity/i
		);
	});
});

describe('parseAsn1', () => {
	it('walks a certificate into its three top-level fields', () => {
		const root = parseAsn1(ISRG_ROOT_X2);
		expect(root.tag).toBe('SEQUENCE');
		expect(root.children).toHaveLength(3);
		expect(root.children[2].tag).toBe('BIT STRING');
	});

	it('rejects input that is not DER with a meaningful message', () => {
		expect(() => parseAsn1('definitely not der')).toThrowError(/could not be parsed as ASN\.1/i);
	});

	it('rejects unexpected trailing bytes after the top-level structure', () => {
		// Concatenate two complete certificates: the parser consumes the first
		// SEQUENCE and must surface the second one as unexpected trailing data
		// rather than silently parsing only the first.
		const body = ISRG_ROOT_X2.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
		const doubled = `-----BEGIN CERTIFICATE-----\n${body}${body}\n-----END CERTIFICATE-----`;
		expect(() => parseAsn1(doubled)).toThrowError(/trailing byte/i);
	});

	it('rejects private-key blocks before parsing their structure', () => {
		expect(() => parseAsn1(PRIVATE_KEY)).toThrowError(/private keys are not accepted/i);
	});
});

describe('convertArtefact / buildPkcs7', () => {
	it.each(['native', 'fallback'])('preserves every byte with %s codecs', (mode) => {
		const der = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
		const base64 = der.toString('base64');
		if (mode === 'fallback') {
			class LegacyBytes extends Uint8Array {}
			Object.defineProperty(LegacyBytes, 'fromBase64', { value: undefined });
			Object.defineProperty(LegacyBytes.prototype, 'toBase64', { value: undefined });
			Object.defineProperty(LegacyBytes.prototype, 'toHex', { value: undefined });
			vi.stubGlobal('Uint8Array', LegacyBytes);
		}
		try {
			const [item] = convertArtefact(base64);
			expect(Buffer.from(item.der)).toEqual(der);
			expect(item.derHex).toBe(der.toString('hex'));
			expect(item.derBase64).toBe(base64);
			expect(item.pem.split('\n').slice(1, -1)).toEqual(base64.match(/.{1,64}/g));
			for (const bad of ['AA=A', 'A===', 'AA-_', 'AA==AAAA']) {
				expect(() => convertArtefact(bad)).toThrow(/not valid base64/);
			}
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('converts a single PEM certificate to DER representations', () => {
		const items = convertArtefact(ISRG_ROOT_X2);
		expect(items).toHaveLength(1);
		expect(items[0].label).toBe('CERTIFICATE');
		expect(items[0].der.length).toBeGreaterThan(0);
		expect(items[0].derBase64.length).toBeGreaterThan(0);
	});

	it('explodes a PKCS#7 bundle into its certificates', () => {
		const items = convertArtefact(TEST_PKCS7);
		expect(items).toHaveLength(2);
	});

	it('bundles certificates back into a PKCS#7 structure', () => {
		const items = convertArtefact(ISRG_ROOT_X2);
		const bundle = buildPkcs7(items.map((i) => i.der));
		expect(bundle.length).toBeGreaterThan(0);
		expect(bundle[0]).toBe(0x30); // ASN.1 SEQUENCE
	});

	it('rejects a private key even when it travels with a certificate', () => {
		expect(() => convertArtefact(`${PRIVATE_KEY}\n${ISRG_ROOT_X2}`)).toThrowError(
			/private keys are not accepted/i
		);
	});
});

describe('generateSelfSigned', () => {
	it('produces a self-signed EC certificate that decodes back', async () => {
		const { certificatePem, privateKeyPem } = await generateSelfSigned({
			commonName: 'test.example',
			organization: 'pki-toolbox',
			country: 'FR',
			keyAlgorithm: 'ec-p256',
			validityDays: 365,
			sans: ['test.example'],
			isCa: false
		});
		expect(certificatePem).toContain('BEGIN CERTIFICATE');
		expect(privateKeyPem).toContain('BEGIN PRIVATE KEY');

		const cert = await decodeCertificate(certificatePem);
		expect(cert.isSelfSigned).toBe(true);
		expect(cert.subject).toContain('test.example');
		expect(cert.publicKey.curve).toBe('P-256');
		expect(cert.subjectAltNames.map((s) => s.value)).toContain('test.example');
	});

	it('marks the certificate as a CA when requested', async () => {
		const { certificatePem } = await generateSelfSigned({
			commonName: 'Test Root CA',
			keyAlgorithm: 'rsa-2048',
			validityDays: 3650,
			sans: [],
			isCa: true
		});
		const cert = await decodeCertificate(certificatePem);
		expect(cert.isCA).toBe(true);
		expect(cert.publicKey.family).toBe('RSA');
	});
});
