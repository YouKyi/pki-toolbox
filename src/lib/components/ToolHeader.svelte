<script lang="ts">
	/** Standard title block shown at the top of every tool page. */
	import type { Tool } from '#lib/tools.js';
	import Icon from './Icon.svelte';
	import Badge from './Badge.svelte';

	let { tool }: { tool: Tool } = $props();
</script>

<header class="mb-6">
	<div class="flex items-center gap-3">
		<span class="yk-chip grid h-11 w-11 shrink-0 place-items-center bg-surface-2 text-ink-2">
			<Icon name={tool.icon} size={24} />
		</span>
		<h1 class="text-2xl font-bold tracking-tight text-ink">
			{tool.name}
		</h1>
		{#if tool.status === 'beta'}<Badge tone="beta">Beta</Badge>{/if}
		{#if tool.status === 'planned'}<Badge tone="planned">v2</Badge>{/if}
	</div>
	<p class="mt-2 max-w-2xl text-ink-3">{tool.description}</p>
</header>
