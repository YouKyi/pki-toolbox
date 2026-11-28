<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import Navbar from '#lib/components/Navbar.svelte';

	let { children } = $props();

	// The layout mounts after the page it wraps, so this marks the whole page
	// live. Until then a click on a prerendered button is silently lost; the
	// end-to-end suites wait on this instead of retrying their clicks.
	onMount(() => {
		document.documentElement.dataset.hydrated = '';
	});

	/**
	 * `/` puts the caret in the input, the way every tool a system administrator
	 * already lives in does. Ctrl/Cmd+Enter to decode was the product's only
	 * accelerator; this is the other half of the same gesture, and it works from
	 * anywhere on the page.
	 *
	 * A page with several inputs, the signing page, hands it to the first one:
	 * the reader is heading for the top of the form either way.
	 */
	function onKeydown(event: KeyboardEvent) {
		if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
		const active = document.activeElement as HTMLElement | null;
		// A slash typed inside a field is a slash, not a shortcut.
		if (
			active instanceof HTMLInputElement ||
			active instanceof HTMLTextAreaElement ||
			active instanceof HTMLSelectElement ||
			active?.isContentEditable
		) {
			return;
		}
		const field = document.querySelector<HTMLTextAreaElement>('textarea[aria-label]');
		if (field) {
			event.preventDefault();
			field.focus();
			return;
		}
		// Decoded already: the editor is folded into its recap, so reopen it. The
		// input takes the caret itself once it is back on screen.
		const reopen = document.querySelector<HTMLButtonElement>('[data-yk-edit]');
		if (!reopen) return;
		event.preventDefault();
		reopen.click();
	}
</script>

<svelte:window onkeydown={onKeydown} />

<div class="flex min-h-screen flex-col">
	<!-- The charter's `SkipLink`: the first tab stop, hidden until focused, then
	     shown top left as a floating element (surface, ink hairline). -->
	<a href="#main" class="yk-skip">Skip to main content</a>

	<Navbar />

	<main id="main" tabindex="-1" class="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
		{@render children()}
	</main>

	<!-- Le pied de site de la charte (`site-footer`) : clair, sur le fond de la
	     page, ouvert par un filet. Le logo et une ligne qui dit ce que fait
	     l'outil, une colonne de liens, puis la mention légale en IBM Plex Mono. -->
	<footer class="yk-site-footer">
		<div class="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
			<div class="yk-site-footer__top">
				<div class="yk-site-footer__brand">
					<!-- Le logo youkyi tel que le dépôt de marque le fournit, jamais retracé :
					     encre sur papier, blanc sur fond sombre. -->
					<a
						href="https://youkyi.fr"
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex min-h-11 items-center"
					>
						<img
							src="/brand/logo-encre.svg"
							alt="youkyi"
							width="80"
							height="24"
							class="dark:hidden"
						/>
						<img
							src="/brand/logo-blanc.svg"
							alt="youkyi"
							width="80"
							height="24"
							class="hidden dark:block"
						/>
					</a>
					<p class="yk-site-footer__baseline">
						PKI-Toolbox, a self-hosted PKI decoder. 100% client-side, no data ever leaves your
						browser.
					</p>
				</div>
				<div class="yk-site-footer__cols">
					<ul class="yk-site-footer__links">
						<li>
							<a
								href="https://youkyi.fr"
								target="_blank"
								rel="noopener noreferrer"
								class="yk-site-footer__link"
							>
								youkyi.fr
							</a>
						</li>
						<li>
							<a
								href="https://github.com/youkyi/pki-toolbox"
								target="_blank"
								rel="noopener noreferrer"
								class="yk-site-footer__link"
							>
								github
							</a>
						</li>
					</ul>
				</div>
			</div>
			<div class="yk-site-footer__legal">
				<span>© 2026 · Agasseau Alexandre</span>
			</div>
		</div>
	</footer>
</div>
