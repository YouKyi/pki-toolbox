<script lang="ts">
	/**
	 * Catches a render failure in a tool's result region and says so.
	 *
	 * Decoding and rendering fail apart: the parser can accept an artefact that a
	 * component then throws on, and with no boundary the page announced
	 * "decoded" above an empty region. The flow is told, so the status line and
	 * the folded recap stop claiming success too.
	 *
	 * Keyed on the result: a failed boundary stays failed until reset, and every
	 * new decode deserves a fresh attempt at rendering.
	 */
	import type { Snippet } from 'svelte';
	import type { DecodeFlow } from '#lib/decodeFlow.svelte.js';
	import Alert from './Alert.svelte';

	let {
		flow,
		children
	}: {
		flow: Pick<DecodeFlow<unknown>, 'result' | 'renderError' | 'renderFailed'>;
		children: Snippet;
	} = $props();
</script>

{#key flow.result}
	<svelte:boundary onerror={(error) => flow.renderFailed(error)}>
		{@render children()}
		{#snippet failed()}
			<Alert variant="error" title="The result could not be displayed">
				<p>The artefact was read, but this page failed to show it.</p>
				{#if flow.renderError}<p class="mt-2 text-xs text-ink-3">{flow.renderError}</p>{/if}
			</Alert>
		{/snippet}
	</svelte:boundary>
{/key}
