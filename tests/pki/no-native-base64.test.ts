/**
 * bytesToHex, bytesToBase64 and base64ToBytes use the native Uint8Array
 * methods (toHex, toBase64, fromBase64) when the runtime has them, and a
 * manual fallback otherwise. Whether Node ships them depends on its version
 * (24: no, 26: yes), so each path is forced here: the methods are removed for
 * the fallback, and replaced by Buffer-backed spies for the native path.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { base64ToBytes, bytesToBase64 } from '#lib/pki/pem.js';
import { bytesToHex } from '#lib/pki/format.js';

type Target = Record<string, unknown>;
const NATIVE: [Target, string][] = [
	[Uint8Array.prototype as unknown as Target, 'toHex'],
	[Uint8Array.prototype as unknown as Target, 'toBase64'],
	[Uint8Array as unknown as Target, 'fromBase64']
];
let saved: (PropertyDescriptor | undefined)[] = [];

beforeEach(() => {
	saved = NATIVE.map(([target, key]) => Object.getOwnPropertyDescriptor(target, key));
	for (const [target, key] of NATIVE) delete target[key];
});
afterEach(() => {
	NATIVE.forEach(([target, key], i) => {
		delete target[key];
		if (saved[i]) Object.defineProperty(target, key, saved[i]);
	});
});

const BYTES = new Uint8Array([0x00, 0x0f, 0x10, 0x7f, 0x80, 0xfe, 0xff]);
const ALL = Uint8Array.from({ length: 256 }, (_, i) => i);
const ALL_B64 = Buffer.from(ALL).toString('base64');

describe('without native Uint8Array hex/base64', () => {
	it('really runs without the native methods', () => {
		expect('toHex' in BYTES).toBe(false);
		expect('fromBase64' in Uint8Array).toBe(false);
	});

	it('hex-encodes with zero padding', () => {
		expect(bytesToHex(BYTES)).toBe('000f107f80feff');
		expect(bytesToHex(BYTES.buffer)).toBe('000f107f80feff');
	});

	it('base64 round-trips every byte value', () => {
		expect(bytesToBase64(ALL)).toBe(ALL_B64);
		expect(base64ToBytes(ALL_B64)).toEqual(ALL);
	});

	it('rejects invalid base64 with the same message', () => {
		expect(() => base64ToBytes('ab!d')).toThrowError('The content is not valid base64.');
	});
});

describe('with native Uint8Array hex/base64', () => {
	const toHex = vi.fn(function (this: Uint8Array) {
		return Buffer.from(this).toString('hex');
	});
	const toBase64 = vi.fn(function (this: Uint8Array) {
		return Buffer.from(this).toString('base64');
	});
	const fromBase64 = vi.fn((s: string) => new Uint8Array(Buffer.from(s, 'base64')));

	beforeEach(() => {
		vi.clearAllMocks();
		const [[proto], , [ctor]] = NATIVE;
		Object.assign(proto, { toHex, toBase64 });
		Object.assign(ctor, { fromBase64 });
	});

	it('delegates hex encoding', () => {
		expect(bytesToHex(BYTES)).toBe('000f107f80feff');
		expect(toHex).toHaveBeenCalledOnce();
	});

	it('delegates base64 both ways', () => {
		expect(bytesToBase64(ALL)).toBe(ALL_B64);
		expect(base64ToBytes(ALL_B64)).toEqual(ALL);
		expect(toBase64).toHaveBeenCalledOnce();
		expect(fromBase64).toHaveBeenCalledOnce();
	});

	it('maps a native decoding error to the same message', () => {
		fromBase64.mockImplementationOnce(() => {
			throw new SyntaxError('bad');
		});
		expect(() => base64ToBytes('abcd')).toThrowError('The content is not valid base64.');
	});
});
