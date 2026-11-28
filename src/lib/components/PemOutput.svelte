<script lang="ts">
	/**
	 * PEM result block with copy and download actions, shared by the
	 * generation tools.
	 *
	 * Identité 4 · c'est le contenu d'un fichier, pas une session tapée : il est
	 * rendu en composant CodeBlock de la charte, fond encre dans les deux thèmes.
	 * Le titre s'enroule plutôt que de se tronquer : sur mobile, une ellipse
	 * masquerait le seul libellé qui dit de quel artefact il s'agit.
	 */
	import Icon from './Icon.svelte';
	import { writeToClipboard } from '#lib/clipboard.js';
	import { downloadBytes, downloadText } from '#lib/download.js';

	type Props = {
		title: string;
		value: string;
		filename: string;
		/**
		 * Raw bytes to download instead of the displayed text. A DER file is read
		 * on screen as base64 or hex, but what a reader wants on disk is the
		 * binary, not the transcription of it.
		 */
		bytes?: Uint8Array;
		mime?: string;
		/**
		 * Starts closed, showing its bar alone. A block whose content the reader
		 * rarely needs to read still needs to be there to be copied, and a closed
		 * block is its header with nothing under it: no new vocabulary, and copy
		 * and download stay reachable without opening anything.
		 */
		foldable?: boolean;
	};
	let { title, value, filename, bytes, mime, foldable = false }: Props = $props();

	/** Only meaningful while `foldable`: a block that never folds is always open. */
	let open = $state(false);
	const shown = $derived(!foldable || open);
	const bodyId = $props.id();

	function download() {
		if (bytes) downloadBytes(filename, bytes, mime);
		else downloadText(filename, value, mime ?? 'application/x-pem-file');
	}

	let copied = $state(false);

	async function copy() {
		if (await writeToClipboard(value)) {
			copied = true;
			setTimeout(() => (copied = false), 1200);
		}
	}
</script>

<article class="yk-codeblock">
	<header class="yk-codeblock__head flex-wrap {shown ? '' : 'border-b-0'}">
		<span class="yk-codeblock__title [overflow-wrap:anywhere] whitespace-normal">{title}</span>
		<div class="ml-auto flex shrink-0 gap-2">
			{#if foldable}
				<button
					type="button"
					onclick={() => (open = !open)}
					aria-expanded={shown}
					aria-controls={bodyId}
					class="yk-btn yk-btn--xs yk-btn--on-dark"
				>
					<Icon
						name="chevron-down"
						size={16}
						class={shown ? 'rotate-180 transition' : 'transition'}
					/>
					{shown ? 'Hide' : 'Show'}
				</button>
			{/if}
			<button type="button" onclick={copy} class="yk-btn yk-btn--xs yk-btn--on-dark">
				<Icon name={copied ? 'check' : 'copy'} size={16} />
				{copied ? 'Copied' : 'Copy'}
			</button>
			<button type="button" onclick={download} class="yk-btn yk-btn--xs yk-btn--on-dark">
				<Icon name="upload" size={16} class="rotate-180" /> Download
			</button>
		</div>
	</header>
	{#if shown}
		<!-- The text stays whole inside one `code`, not split into the charter's
		     line spans: what is read back from the page (a selection, `innerText`)
		     must be the PEM byte for byte, blank lines included. The inline padding
		     is the one those spans would have carried. -->
		<pre id={bodyId} class="yk-codeblock__body max-h-56"><code class="px-4">{value}</code></pre>
	{/if}
</article>
