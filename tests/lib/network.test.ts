import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

/**
 * The first import compiles the runes module and loads Svelte. On a busy CI
 * runner that alone took about five seconds, the default limit of whichever
 * test happened to run first. Paid here once, with room, instead.
 */
beforeAll(async () => {
	await import('#lib/network.svelte.js');
}, 30_000);

/** A fresh copy of the module: `network` is a singleton that remembers `start()`. */
async function load() {
	vi.resetModules();
	return import('#lib/network.svelte.js');
}

/** Stubs PerformanceObserver; returns what it observed and a way to feed it entries. */
function stubObserver() {
	const observe = vi.fn();
	let emit: (entries: object[]) => void = () => {
		throw new Error('the observer was never constructed');
	};
	vi.stubGlobal(
		'PerformanceObserver',
		class {
			constructor(cb: (list: { getEntries: () => object[] }) => void) {
				emit = (entries) => cb({ getEntries: () => entries });
			}
			observe = observe;
		}
	);
	return { observe, emit: (entries: object[]) => emit(entries) };
}

function stubPolicy(content: string | null) {
	vi.stubGlobal('document', {
		querySelector: () => (content === null ? null : { getAttribute: () => content })
	});
}

describe('connectSrc', () => {
	it('is empty on the server', async () => {
		const { connectSrc } = await load();
		expect(connectSrc()).toBe('');
	});

	it('reads the connect-src directive from the CSP meta tag', async () => {
		const { connectSrc } = await load();
		stubPolicy("default-src 'self'; connect-src 'none'; object-src 'none'");
		expect(connectSrc()).toBe("connect-src 'none'");
	});

	it('is empty when the page carries no policy or no connect-src', async () => {
		const { connectSrc } = await load();
		stubPolicy(null);
		expect(connectSrc()).toBe('');
		stubPolicy("default-src 'self'");
		expect(connectSrc()).toBe('');
	});
});

describe('network watch', () => {
	it('counts only requests able to carry data out, from the mark on', async () => {
		const { network } = await load();
		const observer = stubObserver();
		vi.stubGlobal('performance', { now: () => 100 });

		network.start();
		network.start();
		expect(observer.observe).toHaveBeenCalledOnce();
		expect(observer.observe).toHaveBeenCalledWith({ type: 'resource', buffered: true });

		network.mark();
		expect(network.marked).toBe(true);
		observer.emit([
			{ startTime: 50, initiatorType: 'fetch', name: 'before-mark' },
			{ startTime: 150, initiatorType: 'script', name: 'app.js' },
			{ startTime: 150, initiatorType: 'fetch', name: 'f' },
			{ startTime: 160, initiatorType: 'xmlhttprequest', name: 'x' },
			{ startTime: 170, initiatorType: 'beacon', name: 'b' }
		]);
		expect(network.count).toBe(3);
		expect(network.names).toEqual(['f', 'x', 'b']);

		// Only the last five names are kept, the count keeps going.
		observer.emit(
			['1', '2', '3', '4'].map((name) => ({ startTime: 200, initiatorType: 'fetch', name }))
		);
		expect(network.count).toBe(7);
		expect(network.names).toEqual(['b', '1', '2', '3', '4']);

		network.mark();
		expect(network.count).toBe(0);
		expect(network.names).toEqual([]);
	});

	it('does nothing without PerformanceObserver, and can start once it exists', async () => {
		const { network } = await load();
		vi.stubGlobal('PerformanceObserver', undefined);
		expect(() => network.start()).not.toThrow();

		const observer = stubObserver();
		network.start();
		expect(observer.observe).toHaveBeenCalledOnce();
	});

	it('counts from the start of time when the Performance API is missing', async () => {
		const { network } = await load();
		const observer = stubObserver();
		network.start();
		vi.stubGlobal('performance', undefined);
		network.mark();
		// With a real clock at 100 this entry would predate the mark.
		observer.emit([{ startTime: 5, initiatorType: 'fetch', name: 'early' }]);
		expect(network.count).toBe(1);
		expect(network.names).toEqual(['early']);
	});
});

describe('attemptSend', () => {
	const target = 'https://pki.test/decode-certificate?x=1';

	/** A document that dispatches the given violations once the fetch is made. */
	function stubPage(fetchImpl: () => Promise<unknown>, violations: object[] = []) {
		const listeners = new Set<(event: object) => void>();
		vi.stubGlobal('location', { href: `${target}#frag` });
		vi.stubGlobal('document', {
			addEventListener: (_: string, fn: (event: object) => void) => listeners.add(fn),
			removeEventListener: (_: string, fn: (event: object) => void) => listeners.delete(fn)
		});
		const fetchSpy = vi.fn(() => {
			for (const event of violations) for (const fn of listeners) fn(event);
			return fetchImpl();
		});
		vi.stubGlobal('fetch', fetchSpy);
		return { listeners, fetchSpy };
	}

	afterEach(() => vi.useRealTimers());

	it('reports allowed when the request goes through', async () => {
		const { attemptSend } = await load();
		const page = stubPage(() => Promise.resolve(new Response()));
		await expect(attemptSend()).resolves.toEqual({ outcome: 'allowed' });
		expect(page.fetchSpy).toHaveBeenCalledWith(target, { method: 'HEAD', cache: 'no-store' });
		expect(page.listeners.size).toBe(0);
	});

	it('reports refused only on a violation for the test request', async () => {
		const { attemptSend } = await load();
		const page = stubPage(
			() => Promise.reject(new TypeError('Failed to fetch')),
			[
				{ blockedURI: 'https://elsewhere.test/', effectiveDirective: 'img-src' },
				{ blockedURI: target, effectiveDirective: 'connect-src', violatedDirective: 'x' }
			]
		);
		await expect(attemptSend()).resolves.toEqual({
			outcome: 'refused',
			directive: 'connect-src'
		});
		expect(page.listeners.size).toBe(0);
	});

	it('falls back to the violated directive when the effective one is missing', async () => {
		const { attemptSend } = await load();
		stubPage(
			() => Promise.reject(new TypeError('Failed to fetch')),
			[{ blockedURI: target, effectiveDirective: '', violatedDirective: 'default-src' }]
		);
		await expect(attemptSend()).resolves.toEqual({
			outcome: 'refused',
			directive: 'default-src'
		});
	});

	it('waits for a violation that lands after the rejection', async () => {
		vi.useFakeTimers();
		const { attemptSend } = await load();
		const page = stubPage(() => Promise.reject(new TypeError('Failed to fetch')));
		const result = attemptSend();
		await vi.advanceTimersByTimeAsync(100);
		for (const fn of page.listeners) fn({ blockedURI: target, effectiveDirective: 'connect-src' });
		await expect(result).resolves.toEqual({ outcome: 'refused', directive: 'connect-src' });
	});

	it('reports a plain failure, not a refusal, when no violation arrives (offline)', async () => {
		vi.useFakeTimers();
		const { attemptSend } = await load();
		const page = stubPage(
			() => Promise.reject(new TypeError('Failed to fetch')),
			[{ blockedURI: 'https://elsewhere.test/', effectiveDirective: 'connect-src' }]
		);
		const result = attemptSend();
		await vi.advanceTimersByTimeAsync(1000);
		await expect(result).resolves.toEqual({ outcome: 'failed' });
		expect(page.listeners.size).toBe(0);
	});
});
