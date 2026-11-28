<script module lang="ts">
	export type Row = {
		label: string;
		value: string;
		/** Render the value in a monospace font (hex, DNs, …). */
		mono?: boolean;
		/** Show a copy-to-clipboard button next to the value. */
		copy?: boolean;
	};
</script>

<script lang="ts">
	import Icon from './Icon.svelte';

	let { rows }: { rows: Row[] } = $props();

	let copied = $state<string | null>(null);

	async function copyValue(row: Row) {
		try {
			await navigator.clipboard.writeText(row.value);
			copied = row.label;
			setTimeout(() => {
				if (copied === row.label) copied = null;
			}, 1200);
		} catch {
			/* clipboard unavailable, nothing to do */
		}
	}
</script>

<!-- KeyValue of the charter, in rows: `.yk-meta` draws the keys and the rules
     (an ink rule opens and closes the list, hairlines split the rows, the key
     goes above its value under 640px), `yk-kv__…` adds the copy button.
     The value cell is `minmax(0,1fr)` and breaks with `overflow-wrap: anywhere`
     (both from the charter), so a long unbroken value (hex fingerprint, DN,
     serial) wraps at its spaces and commas first, and inside a token only when
     there is no other choice, instead of being clipped on a narrow screen.
     The key track is fixed rather than the charter's `max-content`: a card
     stacks several of these lists, and their values must start on one line. -->
<dl class="yk-meta yk-kv sm:grid-cols-[200px_minmax(0,1fr)]">
	{#each rows as row (row.label)}
		<dt class="yk-meta__key">{row.label}</dt>
		<dd class="yk-meta__val yk-kv__val {row.mono ? 'yk-meta__val--mono' : ''}">
			<span class="yk-kv__text">{row.value}</span>
			{#if row.copy && row.value}
				<!-- The charter's copy button: 24px drawn, a negative block margin so
				     that its outer box equals the value's first line (a row with a copy
				     button is exactly as tall as one without), and a 44px hit area from
				     an invisible `::after`. The word says the state, the icon doubles it.
				     `after:inset-x-0` keeps that hit area to the button's own width (still
				     wider than 44px): the charter lets it bleed 4px sideways, which at the
				     end of the row pushes the value cell 4px wider than its column. -->
				<button
					type="button"
					onclick={() => copyValue(row)}
					class="yk-kv__copy after:inset-x-0"
					data-copy={copied === row.label ? 'done' : undefined}
					aria-label="Copy {row.label}"
					title="Copy"
				>
					<Icon name={copied === row.label ? 'check' : 'copy'} size={16} class="yk-kv__icon" />
					{copied === row.label ? 'Copied' : 'Copy'}
				</button>
			{/if}
		</dd>
	{/each}
</dl>
