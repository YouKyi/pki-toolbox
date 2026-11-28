<script module lang="ts">
	export type BadgeTone =
		| 'neutral'
		| 'accent'
		| 'ready'
		| 'beta'
		| 'planned'
		| 'valid'
		| 'expired'
		| 'pending'
		| 'warn'
		| 'info'
		| 'leaf'
		| 'intermediate'
		| 'root';

	/**
	 * Identité 4 · composant Badge de la charte : un mot en capitales mono, 24 px,
	 * dans un contour. Les tons de la charte : neutre (contour gris), information
	 * (teinte bleue), vérifié (vert), risque (rouge), plus l'avertissement
	 * (orange) que pki-toolbox ajoute : « pas encore valide », « pas de MAC ». Le libellé porte toujours le
	 * sens à lui seul : la couleur ne fait que le doubler. Un rôle dans une chaîne
	 * (feuille, intermédiaire, racine) n'est pas un état : il reste neutre.
	 */
	const LOOK: Record<BadgeTone, string> = {
		neutral: '',
		accent: 'yk-badge--info',
		ready: 'yk-badge--verified',
		beta: 'yk-badge--info',
		planned: '',
		valid: 'yk-badge--verified',
		expired: 'yk-badge--risk',
		pending: 'yk-badge--warning',
		warn: 'yk-badge--warning',
		info: 'yk-badge--info',
		leaf: '',
		intermediate: '',
		root: ''
	};
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * `data` sets a value (a SAN, a key usage, an algorithm) rather than a state:
	 * mono at its own case, because uppercasing a DNS name or an OID changes
	 * what the reader copies down. A value can be long, so it wraps inside the
	 * badge instead of holding the charter's fixed 24px height.
	 */
	let {
		tone = 'neutral',
		data = false,
		children
	}: { tone?: BadgeTone; data?: boolean; children: Snippet } = $props();
</script>

<span
	class="yk-badge shrink-0 {LOOK[tone]} {data
		? 'h-auto min-h-6 max-w-full py-1 text-xs tracking-normal break-all whitespace-normal normal-case'
		: ''}"
>
	{@render children()}
</span>
