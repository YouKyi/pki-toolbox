import { describe, it, expect } from 'vitest';
import '@abraham/reflection';
import {
	X509CertificateGenerator,
	BasicConstraintsExtension,
	KeyUsagesExtension,
	KeyUsageFlags,
	type Extension
} from '@peculiar/x509';
import { decodeChain, validateChain } from '#lib/pki/chain.js';
import { decodeCertificate } from '#lib/pki/parse.js';
import { TEST_LEAF, TEST_INTERMEDIATE, TEST_ROOT, TEST_CHAIN } from '../fixtures/certs';

describe('validateChain', () => {
	it('marks every link valid for an ordered chain', async () => {
		const certs = await Promise.all(
			[TEST_LEAF, TEST_INTERMEDIATE, TEST_ROOT].map(decodeCertificate)
		);
		expect(validateChain(certs)).toEqual([true, true]);
	});

	it('detects a chain pasted in reverse order', async () => {
		const certs = await Promise.all(
			[TEST_ROOT, TEST_INTERMEDIATE, TEST_LEAF].map(decodeCertificate)
		);
		expect(validateChain(certs)).toEqual([false, false]);
	});
});

describe('decodeChain', () => {
	it('decodes a 3-link chain and classifies each role', async () => {
		const chain = await decodeChain(TEST_CHAIN);
		expect(chain.links).toHaveLength(3);
		expect(chain.links.map((l) => l.role)).toEqual(['leaf', 'intermediate', 'root']);
	});

	it('verifies every issuer↔subject link of a valid chain', async () => {
		const chain = await decodeChain(TEST_CHAIN);
		expect(chain.links[0].issuedByNext).toBe(true);
		expect(chain.links[1].issuedByNext).toBe(true);
		expect(chain.links[2].issuedByNext).toBe(null);
		expect(chain.problems).toEqual([]);
		expect(chain.consistent).toBe(true);
		expect(chain.complete).toBe(true);
	});

	it('flags a chain that is not correctly ordered', async () => {
		const reversed = `${TEST_ROOT}\n${TEST_INTERMEDIATE}\n${TEST_LEAF}`;
		const chain = await decodeChain(reversed);
		expect(chain.complete).toBe(false);
		expect(chain.links[0].issuedByNext).toBe(false);
		expect(kinds(chain)).toContain('signature');
	});

	it('throws a meaningful error when the input contains no certificate block', async () => {
		await expect(
			decodeChain('-----BEGIN NONSENSE-----\nAAAA\n-----END NONSENSE-----')
		).rejects.toThrowError(/no PEM CERTIFICATE block/i);
	});
});

// Hostile chains a supplier can mint: every signature verifies, yet a path
// validator would reject them. None of them may be reported as complete.
const DAY = 86_400_000;
const EC = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
const newKeys = () => crypto.subtle.generateKey(EC, true, ['sign', 'verify']);
const CA_KU = new KeyUsagesExtension(KeyUsageFlags.keyCertSign | KeyUsageFlags.cRLSign, true);

type Node = { name: string; keys: CryptoKeyPair; pem: string };
type Opts = {
	issuerName?: string;
	ca?: boolean;
	pathLen?: number;
	ku?: KeyUsagesExtension | null;
	notBefore?: Date;
	notAfter?: Date;
	signer?: CryptoKeyPair;
};

/** Issue `name` under `issuer` (self-signed when absent), CA by default. */
async function mint(name: string, issuer: Node | null, o: Opts = {}): Promise<Node> {
	const keys = await newKeys();
	const ca = o.ca ?? true;
	const extensions: Extension[] = [new BasicConstraintsExtension(ca, o.pathLen, true)];
	const ku = o.ku === undefined ? (ca ? CA_KU : null) : o.ku;
	if (ku) extensions.push(ku);
	const cert = await X509CertificateGenerator.create({
		serialNumber: '01',
		subject: name,
		issuer: o.issuerName ?? issuer?.name ?? name,
		notBefore: o.notBefore ?? new Date(Date.now() - DAY),
		notAfter: o.notAfter ?? new Date(Date.now() + 365 * DAY),
		signingAlgorithm: EC,
		publicKey: keys.publicKey,
		signingKey: (o.signer ?? issuer?.keys ?? keys).privateKey,
		extensions
	});
	return { name, keys, pem: cert.toString('pem') };
}

const bundle = (...nodes: Node[]) => nodes.map((n) => n.pem).join('\n');
const kinds = (c: { problems: { kind: string }[] }) => c.problems.map((p) => p.kind);

describe('decodeChain path checks', () => {
	it('rejects a leaf signed by a CA:FALSE certificate', async () => {
		const root = await mint('CN=Root', null);
		const notCa = await mint('CN=Not a CA', root, { ca: false });
		const victim = await mint('CN=victim.test', notCa, { ca: false });
		const chain = await decodeChain(bundle(victim, notCa, root));
		expect(chain.links.every((l) => l.issuedByNext !== false)).toBe(true);
		expect(chain.problems).toEqual([
			{ index: 0, kind: 'issuer-not-ca', message: expect.stringMatching(/#2 is not a CA/) }
		]);
		expect(chain.consistent).toBe(false);
		expect(chain.complete).toBe(false);
	});

	it('rejects an issuer whose key usage lacks keyCertSign', async () => {
		const root = await mint('CN=Root', null);
		const sub = await mint('CN=Sub', root, {
			ku: new KeyUsagesExtension(KeyUsageFlags.digitalSignature, true)
		});
		const leaf = await mint('CN=leaf.test', sub, { ca: false });
		const chain = await decodeChain(bundle(leaf, sub, root));
		expect(kinds(chain)).toEqual(['issuer-key-usage']);
		expect(chain.complete).toBe(false);
	});

	it('rejects a fully expired chain', async () => {
		const dates = {
			notBefore: new Date(Date.now() - 20 * DAY),
			notAfter: new Date(Date.now() - DAY)
		};
		const root = await mint('CN=Root', null, dates);
		const sub = await mint('CN=Sub', root, dates);
		const leaf = await mint('CN=leaf.test', sub, { ca: false, ...dates });
		const chain = await decodeChain(bundle(leaf, sub, root));
		expect(kinds(chain)).toEqual(['validity', 'validity', 'validity']);
		expect(chain.problems[0].message).toMatch(/expired/);
		expect(chain.complete).toBe(false);
	});

	it('rejects a certificate that is not yet valid', async () => {
		const root = await mint('CN=Root', null, {
			notBefore: new Date(Date.now() + DAY),
			notAfter: new Date(Date.now() + 2 * DAY)
		});
		const chain = await decodeChain(root.pem);
		expect(chain.problems[0].message).toMatch(/not yet valid/);
	});

	it('rejects a pathLen=0 root above two sub-CAs', async () => {
		const root = await mint('CN=Root', null, { pathLen: 0 });
		const sub1 = await mint('CN=Sub 1', root);
		const sub2 = await mint('CN=Sub 2', sub1);
		const leaf = await mint('CN=leaf.test', sub2, { ca: false });
		const chain = await decodeChain(bundle(leaf, sub2, sub1, root));
		expect(chain.problems).toEqual([
			{ index: 3, kind: 'path-length', message: expect.stringMatching(/allows 0 .* 2 follow/) }
		]);
		expect(chain.complete).toBe(false);
	});

	it('accepts a pathLen constraint that holds', async () => {
		const root = await mint('CN=Root', null, { pathLen: 1 });
		const sub = await mint('CN=Sub', root, { pathLen: 0 });
		const leaf = await mint('CN=leaf.test', sub, { ca: false });
		const chain = await decodeChain(bundle(leaf, sub, root));
		expect(chain.problems).toEqual([]);
		expect(chain.complete).toBe(true);
	});

	it('rejects an issuer DN mismatch even when the right key signed', async () => {
		const root = await mint('CN=Root', null);
		const sub = await mint('CN=Sub', root);
		const leaf = await mint('CN=leaf.test', sub, { ca: false, issuerName: 'CN=Someone else' });
		const chain = await decodeChain(bundle(leaf, sub, root));
		expect(chain.links[0].issuedByNext).toBe(true);
		expect(kinds(chain)).toEqual(['name-mismatch']);
		expect(chain.complete).toBe(false);
	});

	it('does not call a lone self-signed CA:FALSE certificate a root', async () => {
		const lone = await mint('CN=lone.test', null, { ca: false });
		const chain = await decodeChain(lone.pem);
		expect(chain.links[0].certificate.isSelfSigned).toBe(true);
		expect(chain.links[0].role).toBe('leaf');
		expect(kinds(chain)).toEqual(['last-not-ca']);
		expect(chain.complete).toBe(false);
	});

	it('flags a self-issued last certificate whose self-signature does not verify', async () => {
		const other = await newKeys();
		const fake = await mint('CN=Root', null, { signer: other });
		const chain = await decodeChain(fake.pem);
		expect(chain.links[0].certificate.isSelfSigned).toBe(false);
		expect(chain.links[0].role).toBe('intermediate');
		expect(kinds(chain)).toEqual(['self-signature']);
		expect(chain.complete).toBe(false);
	});

	it('reports a healthy leaf + intermediate without root as consistent, not complete', async () => {
		const root = await mint('CN=Root', null);
		const sub = await mint('CN=Sub', root);
		const leaf = await mint('CN=leaf.test', sub, { ca: false });
		const chain = await decodeChain(bundle(leaf, sub));
		expect(chain.problems).toEqual([]);
		expect(chain.consistent).toBe(true);
		expect(chain.complete).toBe(false);
		expect(chain.links.map((l) => l.role)).toEqual(['leaf', 'intermediate']);
	});
});
