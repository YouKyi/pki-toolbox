<script module lang="ts">
	import type { Asn1Node } from '#lib/pki/asn1.js';

	/**
	 * Monochrome, like the charter's CodeBlock: the blue is kept for action, so
	 * a tag reads by its name and its weight, not by a hue. Structure in ink at
	 * 500, universal leaves in muted ink, context-specific tags lighter still.
	 */
	function tagColor(node: Asn1Node): string {
		if (node.tagClass !== 'Universal') return 'text-ink-3';
		if (node.tag === 'SEQUENCE' || node.tag === 'SET') return 'text-ink font-medium';
		return 'text-ink-2';
	}
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import Icon from './Icon.svelte';
	import Self from './Asn1Tree.svelte';

	let { node, depth = 0 }: { node: Asn1Node; depth?: number } = $props();

	// Seed the open/closed state from the depth once; it is toggled freely after.
	let open = $state(untrack(() => depth < 6));

	const expandable = $derived(node.constructed && node.children.length > 0);
</script>

<div class="font-mono text-[length:var(--yk-text-code)] leading-[var(--yk-leading-code)]">
	<div class="flex items-baseline gap-2">
		{#if expandable}
			<button
				type="button"
				onclick={() => (open = !open)}
				aria-expanded={open}
				class="flex items-baseline gap-1 rounded text-left hover:bg-surface-2"
			>
				<Icon
					name="chevron-down"
					size={16}
					class="shrink-0 transition-transform {open ? '' : '-rotate-90'}"
				/>
				<span class="font-semibold {tagColor(node)}">{node.tag}</span>
				<span class="text-xs text-ink-3">
					{node.children.length} element{node.children.length > 1 ? 's' : ''}
				</span>
			</button>
		{:else}
			<!-- 20px: the chevron (16) and its gap (4), so a leaf lines up with a branch. -->
			<span class="pl-5 font-semibold {tagColor(node)}">{node.tag}</span>
			{#if node.value}
				<span class="break-all text-ink">{node.value}</span>
			{:else if node.tag !== 'NULL'}
				<span class="text-ink-3">(empty)</span>
			{/if}
		{/if}
		<span class="ml-auto shrink-0 pl-3 text-xs text-ink-3">
			@{node.offset} · {node.length} B
		</span>
	</div>

	{#if expandable && open}
		<div class="ml-2 border-l border-line pl-3">
			{#each node.children as child, i (i)}
				<Self node={child} depth={depth + 1} />
			{/each}
		</div>
	{/if}
</div>
