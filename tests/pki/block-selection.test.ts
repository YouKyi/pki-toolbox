/**
 * One paste, one reading. `splitBlocks` decides which PEM blocks exist, and
 * every tool reads the same ones: a block whose label the app does not
 * recognise can no longer be picked by the parser behind the app's back, and
 * whatever a tool did not read is counted so the page can say so.
 */
import { describe, it, expect } from 'vitest';
import { decodeCertificate } from '#lib/pki/parse.js';
import { decodeChain } from '#lib/pki/chain.js';
import { detectArtefact } from '#lib/pki/detect.js';
import {
	certificatePem,
	derToPem,
	isCertificateLabel,
	pemToDer,
	splitBlocks,
	unreadBlocks
} from '#lib/pki/pem.js';
import { TEST_LEAF, TEST_INTERMEDIATE, TEST_ROOT, ISRG_ROOT_X1 } from '../fixtures/certs';

/** The same certificate under another label, as a decoy would carry it. */
const relabel = (pem: string, label: string) =>
	pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, `-----$1 ${label}-----`);

/** What `openssl x509 -trustout` writes: the DER plus an X509_CERT_AUX trailer. */
function trusted(pem: string): string {
	// SEQUENCE { SEQUENCE { OID serverAuth } }: trust settings for TLS servers.
	const aux = [0x30, 0x0c, 0x30, 0x0a, 0x06, 0x08, 0x2b, 0x06, 0x01, 0x05, 0x05, 0x07, 0x03, 0x01];
	return derToPem(new Uint8Array([...pemToDer(pem), ...aux]), 'TRUSTED CERTIFICATE');
}

async function sha256(pem: string) {
	return (await decodeCertificate(pem)).fingerprints.sha256;
}

describe('certificate labels', () => {
	it('names the three certificate labels and nothing else', () => {
		const yes = ['CERTIFICATE', 'X509 CERTIFICATE', 'TRUSTED CERTIFICATE'];
		const no = ['NEW CERTIFICATE REQUEST', 'CERTIFICATE REQUEST', 'certificate'];
		expect(yes.every(isCertificateLabel)).toBe(true);
		expect(no.some(isCertificateLabel)).toBe(false);
	});
});

describe('unreadBlocks', () => {
	it('counts every BEGIN marker the caller did not use', () => {
		expect(unreadBlocks(`${relabel(TEST_LEAF, 'certificate')}\n${TEST_ROOT}`, 1)).toBe(1);
		expect(unreadBlocks(TEST_ROOT, 1)).toBe(0);
	});

	it('never goes below zero, for a bare base64 paste', () => {
		expect(unreadBlocks('MIIB', 1)).toBe(0);
	});
});

describe('certificatePem', () => {
	it('keeps a plain block as it is', () => {
		const [block] = splitBlocks(TEST_ROOT);
		expect(certificatePem(block)).toBe(block.pem);
	});

	it('strips the trust trailer from a TRUSTED CERTIFICATE', () => {
		const [block] = splitBlocks(trusted(TEST_ROOT));
		expect(pemToDer(certificatePem(block))).toEqual(pemToDer(TEST_ROOT));
	});

	it('handles a short-form length and leaves a malformed body to the parser', () => {
		const short = derToPem(new Uint8Array([0x30, 0x01, 0x05, 0xff]), 'TRUSTED CERTIFICATE');
		expect([...pemToDer(certificatePem(splitBlocks(short)[0]))]).toEqual([0x30, 0x01, 0x05]);
		const truncated = derToPem(new Uint8Array([0x30, 0x82, 0x7f, 0xff]), 'TRUSTED CERTIFICATE');
		expect([...pemToDer(certificatePem(splitBlocks(truncated)[0]))]).toEqual([
			0x30, 0x82, 0x7f, 0xff
		]);
	});
});

describe('a lowercase decoy before a standard block', () => {
	const paste = `${relabel(TEST_LEAF, 'certificate')}\n${TEST_ROOT}`;

	it('is not the certificate decode-certificate and fingerprint read', async () => {
		expect(await sha256(paste)).toBe(await sha256(TEST_ROOT));
	});

	it('agrees with decode-chain and detect, and is counted as unread', async () => {
		const chain = await decodeChain(paste);
		expect(chain.links.map((l) => l.certificate.fingerprints.sha256)).toEqual([
			await sha256(TEST_ROOT)
		]);
		expect(chain.ignored).toBe(1);
		expect(detectArtefact(paste)?.kind).toBe('certificate');
		expect(unreadBlocks(paste, 1)).toBe(1);
	});
});

describe('labels splitBlocks rejects', () => {
	it('refuses a paste whose only block has a hyphenated label', async () => {
		await expect(decodeCertificate(relabel(TEST_ROOT, 'X509-CERTIFICATE'))).rejects.toThrow(
			/does not look like an X.509 certificate.*no PEM block labelled CERTIFICATE/
		);
	});

	it('refuses a paste whose only block has a lowercase label', async () => {
		await expect(decodeCertificate(relabel(TEST_ROOT, 'certificate'))).rejects.toThrow(
			/no PEM block labelled CERTIFICATE/
		);
	});

	it('reads the standard block after a hyphenated decoy, and says so', async () => {
		const paste = `${relabel(TEST_LEAF, 'X509-CERTIFICATE')}\n${TEST_ROOT}`;
		expect(await sha256(paste)).toBe(await sha256(TEST_ROOT));
		expect((await decodeChain(paste)).ignored).toBe(1);
	});

	it('still reads a bare base64 DER', async () => {
		const bare = TEST_ROOT.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
		expect(await sha256(bare)).toBe(await sha256(TEST_ROOT));
	});
});

describe('TRUSTED CERTIFICATE', () => {
	it('is read as its certificate by decode-certificate', async () => {
		expect(await sha256(trusted(TEST_LEAF))).toBe(await sha256(TEST_LEAF));
	});

	it('is a link of the chain, not a silent gap', async () => {
		const chain = await decodeChain(`${trusted(TEST_LEAF)}\n${TEST_INTERMEDIATE}\n${TEST_ROOT}`);
		expect(chain.links.map((l) => l.role)).toEqual(['leaf', 'intermediate', 'root']);
		expect(chain.links[0].issuedByNext).toBe(true);
		expect(chain.complete).toBe(true);
		expect(chain.ignored).toBe(0);
	});

	it('counts as a certificate for detect', () => {
		expect(detectArtefact(`${trusted(TEST_LEAF)}\n${TEST_ROOT}`)?.kind).toBe('chain');
	});
});

describe('paste shapes that read as before', () => {
	it('reads CRLF input', async () => {
		const crlf = `${TEST_LEAF}\n${TEST_ROOT}`.replace(/\n/g, '\r\n');
		expect(await sha256(crlf)).toBe(await sha256(TEST_LEAF));
		const chain = await decodeChain(crlf);
		expect(chain.links).toHaveLength(2);
		expect(chain.ignored).toBe(0);
	});

	it('reads a block surrounded by text', async () => {
		const noisy = `subject=CN = ISRG Root X1\n${ISRG_ROOT_X1}\nissuer=whatever\n`;
		expect(await sha256(noisy)).toBe(await sha256(ISRG_ROOT_X1));
		expect(unreadBlocks(noisy, 1)).toBe(0);
		expect((await decodeChain(noisy)).ignored).toBe(0);
	});

	it('reports nothing for a single standard block', async () => {
		expect(unreadBlocks(TEST_ROOT, 1)).toBe(0);
		expect((await decodeChain(TEST_ROOT)).ignored).toBe(0);
	});
});
