<script module lang="ts">
	export type AlertVariant = 'error' | 'warn' | 'info' | 'success';

	/**
	 * Identité 4 · composant Alert de la charte : une surface blanche, un contour
	 * d'un pixel dans le ton, le marqueur du ton, le titre en gras puis le fait.
	 * Bleu pour l'information, orange pour l'avertissement (rôle ajouté par
	 * pki-toolbox, la charte n'en a pas), rouge pour l'erreur et le vrai
	 * problème, vert pour ce qui est vérifié.
	 */
	type Tone = 'info' | 'warning' | 'risk' | 'verified';

	const TONE: Record<AlertVariant, Tone> = {
		error: 'risk',
		warn: 'warning',
		info: 'info',
		success: 'verified'
	};
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		variant = 'info',
		title,
		id,
		children
	}: { variant?: AlertVariant; title?: string; id?: string; children?: Snippet } = $props();

	const tone = $derived(TONE[variant]);
</script>

<!-- The title keeps its own line: the charter runs it into the fact as « Risque. »,
     but these titles carry no period, and run on they would read as one sentence. -->
<div {id} class="yk-alert yk-alert--{tone}">
	<span class="yk-alert__icon">
		<!-- Marker of the charter (Lucide, ISC): the shape doubles the tone, the
		     title says it in words. -->
		<svg class="yk-marker yk-marker--{tone}" viewBox="0 0 24 24" aria-hidden="true">
			{#if tone === 'risk'}
				<!-- An octagon for a real problem, a triangle for a warning: the two
				     differ in shape, not only in hue. -->
				<path
					d="M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z"
				/>
				<path d="M12 8v4" />
				<path d="M12 16h.01" />
			{:else if tone === 'warning'}
				<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
				<path d="M12 9v4" />
				<path d="M12 17h.01" />
			{:else if tone === 'verified'}
				<circle cx="12" cy="12" r="10" />
				<path d="m9 12 2 2 4-4" />
			{:else}
				<circle cx="12" cy="12" r="10" />
				<path d="M12 16v-4" />
				<path d="M12 8h.01" />
			{/if}
		</svg>
	</span>
	<div class="yk-alert__text">
		{#if title}<p class="yk-alert__title">{title}</p>{/if}
		{#if children}<div class="break-words {title ? 'mt-1' : ''}">{@render children()}</div>{/if}
	</div>
</div>
