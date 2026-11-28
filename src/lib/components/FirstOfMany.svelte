<script lang="ts">
	/**
	 * Says out loud that the paste carried more than one certificate.
	 *
	 * These tools read the first one, which is the right answer for a server
	 * bundle and a reasonable one for a fullchain, but silence about the other
	 * two lets a reader believe their file held a single certificate. The line
	 * states the count and what is on screen; the carry line underneath already
	 * offers the tool that reads them all.
	 *
	 * Anything else the paste carries (a key, a CSR, a block under a label this
	 * tool does not recognise) was not read either, and the alert says so: a
	 * decoy ahead of the certificate must not pass in silence. A private key is
	 * the normal companion of a server bundle, so it gets a neutral line of its
	 * own rather than the warning.
	 */
	import Icon from './Icon.svelte';
	import Alert from './Alert.svelte';
	import { isCertificateLabel, splitBlocks, unreadBlocks } from '#lib/pki/pem.js';
	import { detectPrivateKey } from '#lib/pki/detect.js';

	type Props = {
		/** What was decoded, as it was pasted. */
		input: string;
		/** What the tool did with the first one, as a sentence. */
		reading: string;
	};

	let { input, reading }: Props = $props();

	const blocks = $derived(splitBlocks(input));
	const count = $derived(blocks.filter((block) => isCertificateLabel(block.type)).length);
	const keys = $derived(
		blocks.filter((block) => !isCertificateLabel(block.type) && detectPrivateKey(block.pem)).length
	);
	// Every BEGIN marker that is neither one of the certificates nor a key counted above.
	const others = $derived(unreadBlocks(input, count + keys));
</script>

<!-- The neutral lines carry the charter's marker in its note tone, held to the
     height of the first line so it centres on it. -->
{#if count > 1}
	<p class="flex items-start gap-2 text-sm text-ink-2">
		<span class="flex h-5 shrink-0 items-center">
			<Icon name="info" size={16} class="yk-marker yk-marker--sm yk-marker--note" />
		</span>
		<span>This paste carries {count} certificates. {reading}</span>
	</p>
{/if}
{#if keys > 0}
	<p class="flex items-start gap-2 text-sm text-ink-2">
		<span class="flex h-5 shrink-0 items-center">
			<Icon name="info" size={16} class="yk-marker yk-marker--sm yk-marker--note" />
		</span>
		<span>
			This paste also carries {keys === 1 ? 'a private key' : `${keys} private keys`}, which this
			tool does not read.
		</span>
	</p>
{/if}
{#if others > 0}
	<Alert variant="warn" title="Part of this paste was not read">
		{others} other PEM block{others === 1 ? '' : 's'} of this paste {others === 1 ? 'was' : 'were'} not
		read: not a certificate, or a label this tool does not recognise (labels are upper case, e.g. CERTIFICATE).
	</Alert>
{/if}
