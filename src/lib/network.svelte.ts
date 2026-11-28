/**
 * What the page can prove about its own network use.
 *
 * The product's first principle is that the proof beats the promise, and the
 * privacy claim was the one claim it only ever asserted. Two facts make it
 * checkable without a backend and without trusting the sentence: the policy the
 * page carries in its markup, read back from the page itself, and a count of
 * the script-initiated requests made since the reader handed an artefact over.
 * Each is stated for exactly what it measures, nothing broader.
 */

/**
 * The initiator types counted: `fetch`, `XMLHttpRequest` and `sendBeacon`, the
 * three ways a script sends a payload of its choosing, and exactly what
 * `connect-src` governs. Images, stylesheets, scripts, frames and navigations
 * are deliberately not counted: the page loads its own chunks and fonts at any
 * time, so counting them would only add noise, and the Resource Timing API
 * never reports WebSockets or requests the policy blocked. What keeps an
 * artefact out of those channels is the page's own source, which never builds
 * a URL from one.
 */
const CARRIERS = new Set(['fetch', 'xmlhttprequest', 'beacon']);

/**
 * The page's own `connect-src`, read from the Content-Security-Policy meta tag
 * SvelteKit emits on every prerendered page. Read, not hardcoded: a string in
 * the source would be one more claim. It is the meta policy only: a policy sent
 * as an HTTP header also applies but is invisible from here, which is why the
 * live attempt below, not this string, is the proof of enforcement.
 */
export function connectSrc(): string {
	if (typeof document === 'undefined') return '';
	const policy =
		document
			.querySelector('meta[http-equiv="content-security-policy" i]')
			?.getAttribute('content') ?? '';
	return (
		policy
			.split(';')
			.map((directive) => directive.trim())
			.find((directive) => directive.startsWith('connect-src')) ?? ''
	);
}

export type Attempt =
	{ outcome: 'allowed' } | { outcome: 'refused'; directive: string } | { outcome: 'failed' };

/**
 * How long a rejected attempt waits for its violation report. The event is
 * queued as its own task and may land just after the rejection; a refusal has
 * no business taking longer than this to be reported.
 */
const VIOLATION_GRACE_MS = 500;

/**
 * Asks the browser for a fetch and reports what happened. The target is this
 * page's own URL, so a deployment that failed to enforce the policy fetches the
 * document it already served, with no payload and no third party.
 *
 * A rejection alone proves nothing: an offline tab or a stopped server rejects
 * too. Only a `securitypolicyviolation` event naming this very request makes it
 * a refusal by the policy; anything else is reported as a plain failure.
 */
export async function attemptSend(): Promise<Attempt> {
	// A violation report never carries the fragment, so neither does the target.
	const target = location.href.split('#')[0];
	let report!: (directive: string) => void;
	const violation = new Promise<string>((resolve) => (report = resolve));
	const onViolation = (event: SecurityPolicyViolationEvent) => {
		if (event.blockedURI === target) report(event.effectiveDirective || event.violatedDirective);
	};
	document.addEventListener('securitypolicyviolation', onViolation);
	try {
		await fetch(target, { method: 'HEAD', cache: 'no-store' });
		return { outcome: 'allowed' };
	} catch {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const directive = await Promise.race([
			violation,
			new Promise<null>((resolve) => (timer = setTimeout(resolve, VIOLATION_GRACE_MS, null)))
		]);
		clearTimeout(timer);
		return directive === null ? { outcome: 'failed' } : { outcome: 'refused', directive };
	} finally {
		document.removeEventListener('securitypolicyviolation', onViolation);
	}
}

class NetworkWatch {
	/** fetch, XHR and beacon requests seen since the last mark. */
	count = $state(0);
	/** Their names, so the number is auditable instead of merely reassuring. */
	names = $state<string[]>([]);
	/** True once the reader has handed the page an artefact. */
	marked = $state(false);

	#since = 0;
	#started = false;

	/** Observes once per page; every input may call it. */
	start(): void {
		if (this.#started || typeof PerformanceObserver === 'undefined') return;
		this.#started = true;
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries()) this.#record(entry as PerformanceResourceTiming);
		}).observe({ type: 'resource', buffered: true });
	}

	/**
	 * Restarts the count from now. The question a reader actually has is not
	 * "has this page ever loaded a font", it is "did what I just pasted go
	 * anywhere", so the count runs from the moment they pasted.
	 */
	mark(): void {
		this.#since = typeof performance === 'undefined' ? 0 : performance.now();
		this.count = 0;
		this.names = [];
		this.marked = true;
	}

	#record(entry: PerformanceResourceTiming): void {
		if (entry.startTime < this.#since) return;
		if (!CARRIERS.has(entry.initiatorType)) return;
		this.count += 1;
		this.names = [...this.names, entry.name].slice(-5);
	}
}

export const network = new NetworkWatch();
