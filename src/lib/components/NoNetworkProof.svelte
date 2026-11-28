<script lang="ts">
	/**
	 * The privacy claim, at the moment it matters, with the mechanism behind it.
	 *
	 * The sentence used to sit under the action row in the faintest ink on the
	 * page: after the reader had already committed their artefact, and asserting
	 * something they had no way to check. It now sits in the box that receives
	 * the artefact, and it opens onto three things a reader can verify in well
	 * under a minute: the page's meta policy, read back from its own markup; the
	 * number of fetch, XHR and beacon requests since they pasted; and a live
	 * attempt, called refused only when the browser reports the violation.
	 */
	import Icon from './Icon.svelte';
	import { attemptSend, connectSrc, network, type Attempt } from '#lib/network.svelte.js';

	let open = $state(false);
	let directive = $state('');
	let testing = $state(false);
	let attempt = $state<Attempt | null>(null);

	const panelId = $props.id();

	$effect(() => {
		network.start();
		directive = connectSrc();
	});

	async function testPolicy() {
		testing = true;
		attempt = null;
		try {
			attempt = await attemptSend();
		} finally {
			testing = false;
		}
	}
</script>

<div
	class="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-dashed border-slate-300 px-4 py-2.5 dark:border-slate-700"
>
	<Icon name="lock" size={16} class="shrink-0 text-ink-3" />
	<p class="text-sm text-ink-2">Decoded in this page. Nothing you paste leaves it.</p>
	<button
		type="button"
		onclick={() => (open = !open)}
		aria-expanded={open}
		aria-controls={panelId}
		class="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition hover:text-teal-700 max-sm:min-h-11 dark:text-slate-400 dark:hover:text-teal-400"
	>
		{network.marked ? `Verify: ${network.count} requests` : 'Verify'}
		<Icon name="chevron-down" size={13} class={open ? 'rotate-180 transition' : 'transition'} />
	</button>
</div>

{#if open}
	<div
		id={panelId}
		class="space-y-3 border-b border-dashed border-slate-300 px-4 py-3 dark:border-slate-700"
	>
		{#if directive}
			<p class="text-sm text-ink-2">This page's meta policy, read here from its own markup:</p>
			<!-- Du code : bloc terminal de la charte, sombre même en page claire. -->
			<pre class="ykterm ykterm__body">{directive}</pre>
			<p class="text-sm text-ink-2">
				<code class="font-mono text-xs">connect-src</code> governs the requests a script opens
				itself: fetch, XHR, WebSocket, EventSource and beacon. At
				<code class="font-mono text-xs">'none'</code>, the browser refuses all of them. Links,
				images and navigation fall under other rules; what keeps an artefact out of those is this
				page's own source, open for review: no link, image or navigation it makes carries what you
				paste to a server.
			</p>
		{:else}
			<p class="text-sm text-ink-2">
				Nothing in this page's markup, which settles nothing on its own: a policy sent as an HTTP
				header is invisible to the page reading itself, and this one cannot even fetch its own
				headers to look. The build that ships carries the policy in the markup. Here, only the test
				below answers.
			</p>
		{/if}

		<p class="text-sm text-ink-2">
			{#if network.marked}
				<strong class="font-semibold text-ink">{network.count}</strong>
				fetch, XHR or beacon {network.count === 1 ? 'request' : 'requests'} since you pasted.
			{:else}
				Paste an artefact and this counts the fetch, XHR and beacon requests made after it.
			{/if}
		</p>

		{#if network.names.length}
			<ul class="space-y-1 font-mono text-xs break-all text-ink-2">
				{#each network.names as name (name)}
					<li>{name}</li>
				{/each}
			</ul>
		{/if}

		<div class="flex flex-wrap items-center gap-2">
			<button
				type="button"
				onclick={testPolicy}
				disabled={testing}
				class="yk-pressable inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-surface-2 disabled:opacity-50 max-sm:min-h-11 dark:border-slate-700 dark:text-slate-200"
			>
				<Icon name={testing ? 'clock' : 'globe'} size={14} />
				{testing ? 'Trying…' : 'Try to send something'}
			</button>
			{#if attempt}
				<p
					role="status"
					class="text-xs {attempt.outcome === 'allowed'
						? 'text-[color:var(--yk-accent)]'
						: 'text-ink-2'}"
				>
					{#if attempt.outcome === 'refused'}
						Refused by the browser{attempt.directive ? `, on ${attempt.directive}` : ''}. The
						request never left the page.
					{:else if attempt.outcome === 'failed'}
						The request failed, reason unknown (offline?). The browser reported no policy violation,
						so this proves nothing either way.
					{:else}
						The request went through: this deployment is not enforcing the policy.
					{/if}
				</p>
			{/if}
		</div>

		<p class="text-xs text-ink-3">Or check it yourself: open the network tab and decode again.</p>
	</div>
{/if}
