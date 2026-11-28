/**
 * Key material that never says so in its label: a key armoured as a
 * certificate (what a dropped `.der` key used to become), relabelled, pasted
 * as bare base64, or behind a label the old closed table did not list. The
 * veil, the viewer and converter refusals and the handoff all hang on
 * `detectPrivateKey`, so this is where they are pinned down.
 *
 * Every key is generated at test time and thrown away: nothing armoured as a
 * key is written in this file, so the secret scanner has nothing to read and
 * nothing to be told to ignore.
 */
import { describe, it, expect } from 'vitest';
import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import {
	detectArtefact,
	detectBytes,
	detectPrivateKey,
	stripPrivateKeyBlocks
} from '#lib/pki/detect.js';
import { base64ToBytes, derToPem, pemToDer } from '#lib/pki/pem.js';
import { parseAsn1 } from '#lib/pki/asn1.js';
import { convertArtefact } from '#lib/pki/convert.js';
import { carry, takeCarried } from '#lib/handoff.js';
import {
	ISRG_ROOT_X1,
	TEST_CHAIN,
	TEST_CRL,
	TEST_CSR,
	TEST_PKCS7,
	TEST_PKCS12
} from '#lib/samples.js';

const derOf = (key: KeyObject, options: Parameters<KeyObject['export']>[0]) =>
	new Uint8Array(key.export(options) as Buffer);
const b64 = (der: Uint8Array) => Buffer.from(der).toString('base64');

const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const ed = generateKeyPairSync('ed25519');
const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 });

const pkcs8 = {
	'EC P-256': derOf(ec.privateKey, { type: 'pkcs8', format: 'der' }),
	Ed25519: derOf(ed.privateKey, { type: 'pkcs8', format: 'der' }),
	RSA: derOf(rsa.privateKey, { type: 'pkcs8', format: 'der' })
};
const sec1 = derOf(ec.privateKey, { type: 'sec1', format: 'der' });
const pkcs1 = derOf(rsa.privateKey, { type: 'pkcs1', format: 'der' });
const encrypted = derOf(ed.privateKey, {
	type: 'pkcs8',
	format: 'der',
	cipher: 'aes-256-cbc',
	passphrase: 'throwaway'
});

for (const [name, der] of Object.entries(pkcs8)) {
	describe(`${name} PKCS#8 key`, () => {
		const forms: Record<string, string> = {
			'armoured as CERTIFICATE': derToPem(der, 'CERTIFICATE'),
			'armoured as PUBLIC KEY': derToPem(der, 'PUBLIC KEY'),
			'as bare base64': b64(der),
			'under an unlisted label': derToPem(der, 'ED25519 PRIVATE KEY'),
			'under a PGP label': derToPem(der, 'PGP PRIVATE KEY BLOCK'),
			'under a lowercase label': derToPem(der, 'private key'),
			'nested inside another block': derToPem(der, 'CERTIFICATE').replace(
				'\n',
				`\n${derToPem(der, 'PRIVATE KEY')}\n`
			),
			'as a BEGIN marker with no END': derToPem(der, 'PRIVATE KEY').split('-----END')[0],
			'as the base64 of its own PEM text': b64(
				new TextEncoder().encode(derToPem(der, 'PRIVATE KEY'))
			)
		};
		for (const [form, input] of Object.entries(forms)) {
			it(`is named, refused and never carried ${form}`, () => {
				expect(detectPrivateKey(input)).toMatchObject({ kind: 'private-key', slug: null });
				expect(detectArtefact(input)).toMatchObject({ kind: 'private-key', slug: null });
				expect(() => parseAsn1(input)).toThrow(/Private keys/);
				expect(() => convertArtefact(input)).toThrow(/Private keys/);
				expect(detectPrivateKey(stripPrivateKeyBlocks(input))).toBeNull();
			});
		}

		it('is named from the raw bytes of a dropped file', () => {
			expect(detectBytes(der)).toMatchObject({ kind: 'private-key', slug: null });
		});
	});
}

describe('other private-key encodings', () => {
	it('names SEC1 and PKCS#1 keys under a certificate label and as bare bytes', () => {
		for (const der of [sec1, pkcs1]) {
			expect(detectBytes(der)).toMatchObject({ kind: 'private-key' });
			expect(detectPrivateKey(b64(der))).toMatchObject({ kind: 'private-key' });
			expect(detectPrivateKey(derToPem(der, 'CERTIFICATE'))).toMatchObject({
				kind: 'private-key'
			});
		}
	});

	it('names an encrypted PKCS#8 key under any label and as bare bytes', () => {
		expect(detectBytes(encrypted)).toMatchObject({ kind: 'encrypted-private-key' });
		expect(detectPrivateKey(derToPem(encrypted, 'CERTIFICATE'))).toMatchObject({
			kind: 'encrypted-private-key'
		});
		expect(detectArtefact(b64(encrypted))).toMatchObject({ kind: 'encrypted-private-key' });
		expect(detectPrivateKey(derToPem(encrypted, 'encrypted private key'))).toMatchObject({
			kind: 'encrypted-private-key'
		});
	});
});

describe('bundles and the handoff', () => {
	it('keeps the certificate of a bundle whose key hides behind a certificate label', () => {
		const bundle = `${derToPem(pkcs8['EC P-256'], 'CERTIFICATE')}\n${ISRG_ROOT_X1}`;
		expect(detectArtefact(bundle)).toMatchObject({ kind: 'certificate' });
		expect(detectPrivateKey(bundle)).toMatchObject({ kind: 'private-key' });
		expect(stripPrivateKeyBlocks(bundle)).toBe(ISRG_ROOT_X1);
	});

	it('routes by the certificate when the key sits outside the block grammar', () => {
		const bundle = `${derToPem(pkcs8.Ed25519, 'private key')}\n${ISRG_ROOT_X1}`;
		expect(detectArtefact(bundle)).toMatchObject({ kind: 'certificate' });
		expect(detectPrivateKey(bundle)).toMatchObject({ kind: 'private-key' });
		// Only complete blocks travel, so the unparsed key stays behind.
		expect(stripPrivateKeyBlocks(bundle)).toBe(ISRG_ROOT_X1);
	});

	it('strips keys at the single point every handoff goes through', () => {
		carry(`${derToPem(pkcs8.Ed25519, 'private key')}\n${ISRG_ROOT_X1}`);
		expect(takeCarried()).toBe(ISRG_ROOT_X1);
		carry(derToPem(pkcs8.Ed25519, 'PRIVATE KEY').split('-----END')[0]);
		expect(takeCarried()).toBe('');
		carry(`${derToPem(pkcs8.RSA, 'PUBLIC KEY')}\n${TEST_CSR}`);
		expect(takeCarried()).toBe(TEST_CSR);
		carry(b64(pkcs1));
		expect(takeCarried()).toBe('');
	});
});

describe('what is not a private key', () => {
	const spki = derOf(ec.publicKey, { type: 'spki', format: 'der' });

	it('never flags a certificate, chain, CSR, CRL, PKCS#7, PKCS#12 or public key', () => {
		const others = [ISRG_ROOT_X1, TEST_CHAIN, TEST_CSR, TEST_CRL, TEST_PKCS7, TEST_PKCS12];
		for (const input of [...others, derToPem(spki, 'PUBLIC KEY'), b64(spki)]) {
			expect(detectPrivateKey(input)).toBeNull();
			expect(stripPrivateKeyBlocks(input)).toBe(input);
		}
		for (const pem of [ISRG_ROOT_X1, TEST_CSR, TEST_CRL, TEST_PKCS7]) {
			expect(detectBytes(pemToDer(pem))).toMatchObject({ kind: 'der' });
		}
		expect(detectBytes(spki)).toMatchObject({ kind: 'der' });
		expect(detectBytes(base64ToBytes(TEST_PKCS12))).toMatchObject({ kind: 'pkcs12' });
	});

	it('leaves a block whose body is not base64 to its label', () => {
		const broken = '-----BEGIN CERTIFICATE-----\nnot base64!\n-----END CERTIFICATE-----';
		expect(detectPrivateKey(broken)).toBeNull();
		expect(detectArtefact(broken)).toMatchObject({ kind: 'certificate' });
	});

	it('reads no further than a malformed or oversized header allows', () => {
		const shapes = [
			[0x30, 0x80, 0x02, 0x01, 0x00, 0x00, 0x00], // indefinite length
			[0x30, 0x85, 0x01, 0x00, 0x00, 0x00, 0x00], // five length bytes
			[0x30, 0x82, 0x01, 0x00], // length bytes cut short
			[0x30, 0x05, 0x02, 0x01], // content cut short
			[0x30, 0x03, 0x1f, 0x01, 0x00], // high tag number
			[0x30, 0x04, 0x02, 0x03, 0x00, 0x00], // child overruns its parent
			[0x30, 0x04, 0x02, 0x01, 0x00, 0x05], // a lone tag byte at the end
			[0x30, 0x03, 0x02, 0x01, 0x00], // a single child
			[0x30, 0x06, 0x02, 0x01, 0x05, 0x04, 0x01, 0x00], // version 5
			[0x30, 0x07, 0x02, 0x02, 0x00, 0x01, 0x04, 0x01, 0x00], // two-byte version
			[0x30, 0x07, 0x02, 0x01, 0x01, 0x04, 0x00, 0x05, 0x00], // SEC1 with a stray NULL
			[0x30, 0x06, 0x02, 0x01, 0x00, 0x02, 0x01, 0x00], // two integers, not nine
			[0x30, 0x07, 0x02, 0x01, 0x00, 0x30, 0x00, 0x04, 0x00], // empty algorithm
			[0x30, 0x07, 0x30, 0x02, 0x06, 0x01, 0x04, 0x01, 0x00], // algorithm OID overruns
			[0x30, 0x21, ...new Array(11).fill([0x02, 0x01, 0x00]).flat()] // too many children
		];
		for (const bytes of shapes) {
			expect(detectBytes(new Uint8Array(bytes))).toMatchObject({ kind: 'der' });
		}
	});
});
