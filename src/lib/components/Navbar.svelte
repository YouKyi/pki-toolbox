<script lang="ts">
	/**
	 * Top navigation bar (youkyi identity 4). The four tool categories are
	 * dropdown folders; the active one carries a 2px action-blue line over the
	 * bar's closing hairline, and the current tool a pale blue pill. The bar and
	 * its panels are opaque: a floating panel stands off by an ink hairline. The
	 * panels and their rows are the charter's Menu (`.yk-menu__list`,
	 * `.yk-menu__item`), the controls on the right its secondary buttons.
	 *
	 * A11y: this is a disclosure pattern (button toggling a group of links), not a
	 * menubar, so it deliberately does NOT claim role="menu"/"menuitem", which
	 * would promise arrow-key navigation we do not implement. Escape closes the
	 * open folder and returns focus to its trigger; the current page is marked
	 * with aria-current, not colour alone.
	 */
	import { page } from '$app/state';
	import { afterNavigate } from '$app/navigation';
	import { categories, toolsByCategory, toolBySlug, type ToolCategory } from '#lib/tools.js';
	import Icon from './Icon.svelte';
	import Badge from './Badge.svelte';
	import {
		initTheme,
		setThemeMode,
		theme,
		THEME_ICON,
		THEME_LABEL,
		THEME_MODES,
		type ThemeMode
	} from '#lib/theme.svelte.js';
	import { onMount } from 'svelte';

	onMount(initTheme);

	/**
	 * A folder opens on hover and on click, and never closes on the trigger
	 * itself: moving the pointer to a trigger already opened the folder, so a
	 * toggle would shut what the hover had just raised, and a click would look
	 * like it did nothing. Leaving the folder closes it, and so do Escape, a
	 * click outside the bar and any navigation.
	 */
	let openCat = $state<ToolCategory | null>(null);
	let mobileOpen = $state(false);
	let themeOpen = $state(false);
	let navEl: HTMLElement | undefined = $state();
	let themeTrigger: HTMLButtonElement | undefined = $state();
	/** Trigger buttons, so Escape can hand focus back to the one that opened. */
	let triggers = $state<Partial<Record<ToolCategory, HTMLButtonElement>>>({});

	const current = $derived(page.url.pathname);
	/** Category that owns the current route (drives the active underline). */
	const activeCat = $derived(toolBySlug(current.replace(/^\//, ''))?.category ?? null);

	/** The control states the MODE, not the colour it currently resolves to. */
	const themeLabel = $derived(
		`Theme: ${THEME_LABEL[theme.mode]}${theme.mode === 'auto' ? ' (follows the system)' : ''}`
	);

	function chooseTheme(mode: ThemeMode) {
		setThemeMode(mode);
		themeOpen = false;
		themeTrigger?.focus();
	}

	// Any navigation closes the open folder and the mobile panel.
	afterNavigate(({ shallow, type }) => {
		if (shallow && type === 'goto') return;

		openCat = null;
		mobileOpen = false;
		themeOpen = false;
	});

	function onWindowClick(event: MouseEvent) {
		if (navEl && !navEl.contains(event.target as Node)) {
			openCat = null;
			themeOpen = false;
		}
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		if (openCat) {
			const trigger = triggers[openCat];
			openCat = null;
			trigger?.focus();
		}
		if (themeOpen) {
			themeOpen = false;
			themeTrigger?.focus();
		}
		mobileOpen = false;
	}
</script>

<svelte:window onclick={onWindowClick} onkeydown={onKeydown} />

<!-- The charter's `Nav` sits on the page ground, with no plate of its own. The
     bar is sticky, so it takes that ground as its background and a hairline
     under it: content scrolling beneath must not show through. -->
<div bind:this={navEl} class="sticky top-0 z-40 border-b border-line bg-page">
	<nav aria-label="Primary">
		<!-- 56px, not 64. The bar was sized by the 36px wordmark plate while the
		     eye reads 17px labels, which left 23.5px of empty chrome under every
		     word, more than the height of the word itself, and put the section
		     marker further from its label than the label is tall. The plate comes
		     down to 32px with it, so the plate keeps its share of the bar. -->
		<div
			class="yk-nav relative mx-auto h-14 max-w-6xl flex-nowrap justify-start gap-8 px-4 sm:px-6 lg:px-8"
		>
			<!-- La marque de l'outil (même construction que le favicon youkyi : plaque
			     encre, glyphe bleu clair) puis son nom en Inter, au corps « lead » de
			     la charte. Pas de tiret bas. -->
			<a
				href="/"
				class="yk-nav__brand shrink-0 gap-2 text-[length:var(--yk-text-lead)] font-semibold tracking-[-0.01em]"
			>
				<!-- In dark, the mark's ink plate is the bar's own ground: a hairline
				     keeps its edge, as the charter lets a floating element stand off. -->
				<img
					src="/favicon.svg"
					alt=""
					width="28"
					height="28"
					class="shrink-0 rounded-xs dark:outline dark:outline-line"
				/>
				<span>pki-toolbox</span>
			</a>

			<!-- Desktop category folders. The row spans the bar's full height, so a
			     trigger is a full-height band rather than a 44px pill floating in it: the
			     pointer meets the label anywhere in the bar, and the marker below can
			     be welded to the bar's own edge. The labels take the charter's nav
			     link type (15px, 500) and sit 24px apart, as `Nav` sets them. -->
			<div class="hidden items-stretch gap-6 self-stretch lg:flex">
				{#each categories as category (category.id)}
					{@const list = toolsByCategory(category.id)}
					{#if list.length}
						{@const isActive = activeCat === category.id}
						{@const isOpen = openCat === category.id}
						<!-- Opens on hover, and so does the theme control beside it: one gesture
						     for every folder in the bar. -->
						<div
							class="relative flex"
							role="none"
							onmouseenter={() => (openCat = category.id)}
							onmouseleave={() => openCat === category.id && (openCat = null)}
						>
							<!-- `yk-menu__trigger` turns the charter's chevron over from
							     aria-expanded alone: the state and its picture cannot drift. -->
							<button
								type="button"
								bind:this={triggers[category.id]}
								aria-haspopup="true"
								aria-expanded={isOpen}
								onclick={() => (openCat = category.id)}
								class="yk-nav__link yk-menu__trigger relative gap-1 {isActive || isOpen
									? 'text-action'
									: ''}"
							>
								{category.label}
								<svg
									class="yk-menu__chevron"
									viewBox="0 0 24 24"
									aria-hidden="true"
									focusable="false"
								>
									<path d="m6 9 6 6 6-6" />
								</svg>
							</button>

							{#if isActive}
								<!-- La page courante, là où il y a un filet à recouvrir : le trait
								     bleu de 2 px des onglets de la charte (règle 7). Il est posé
								     sur le FILET DE FERMETURE de la barre, pas sous le libellé :
								     accroché à la boîte du bouton il flottait à 12,5px du texte et
								     à 6,5px du filet, rattaché à rien, et il descendait de 8px dès
								     qu'on touchait à la hauteur du bouton. Le trait recouvre le
								     filet neutre exactement sur la largeur de la section ouverte.
								     Bouts droits, comme le filet qu'il remplace. -->
								<span class="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-action"
								></span>
							{/if}

							{#if isOpen}
								<!-- The charter's Menu panel: surface, ink hairline, 12px radius, no
								     shadow. `data-open` on `.yk-menu` is what shows its list.
								     top-full + transparent pt bridges the gap so the pointer never
								     leaves the wrapper on its way down to the panel; the list is
								     put back in that flow (`static`) so the bridge has its width. -->
								<div class="yk-menu absolute top-full left-0 z-40 pt-2" data-open>
									<div class="yk-menu__list static">
										{#each list as tool (tool.slug)}
											{@const isCurrent = current === `/${tool.slug}`}
											<!-- The current tool takes the pale blue pill of `Nav`, the
											     charter's sign for the page you are on. -->
											<a
												href="/{tool.slug}"
												aria-current={isCurrent ? 'page' : undefined}
												class="yk-menu__item {isCurrent
													? 'bg-[color:var(--yk-action-tint)] font-semibold text-action'
													: ''}"
											>
												<span class="yk-menu__icon {isCurrent ? 'text-inherit' : ''}">
													<Icon name={tool.icon} size={16} />
												</span>
												<span class="yk-menu__label">{tool.name}</span>
												{#if tool.status === 'beta'}<Badge tone="beta">Beta</Badge>{/if}
												{#if tool.status === 'planned'}<Badge tone="planned">
														Coming soon
													</Badge>{/if}
											</a>
										{/each}
									</div>
								</div>
							{/if}
						</div>
					{/if}
				{/each}
			</div>

			<div class="ml-auto flex shrink-0 items-center gap-2">
				<!-- Three modes, not a two-state flip: "follows the system" is an answer
				     in its own right, and a toggle cannot express it: it can only leave
				     the reader guessing which of the two states means "I did not
				     choose". The control states the mode, never the resolved colour. -->
				<!-- The same gesture as the folders beside it: the bar behaves one way,
				     whichever of its controls the pointer meets. The click toggle stays
				     for the keyboard and for touch, where a tap is what raises it. -->
				<div
					class="relative"
					role="none"
					onmouseenter={() => (themeOpen = true)}
					onmouseleave={() => (themeOpen = false)}
				>
					<!-- The charter's menu button: a secondary 36px button (44px of hit
					     area) and its chevron. -->
					<button
						type="button"
						bind:this={themeTrigger}
						onclick={() => (themeOpen = true)}
						aria-haspopup="true"
						aria-expanded={themeOpen}
						aria-label={themeLabel}
						title={themeLabel}
						class="yk-btn yk-btn--sm yk-menu__trigger"
					>
						<span class="yk-btn__icon"><Icon name={THEME_ICON[theme.mode]} size={16} /></span>
						<span class="hidden sm:inline">{THEME_LABEL[theme.mode]}</span>
						<svg class="yk-menu__chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
							<path d="m6 9 6 6 6-6" />
						</svg>
					</button>

					{#if themeOpen}
						<!-- The 8px stand-off is padding INSIDE the panel's box, not a margin
						     outside it, exactly as the category folders do it. As a margin it
						     was dead space: crossing it on the way down left the control, the
						     pointer left the group, and the menu shut before it could be
						     reached. The gap looks the same and the hit region is continuous. -->
						<div class="yk-menu absolute top-full right-0 z-40 pt-2" data-open>
							<div class="yk-menu__list static" role="menu" aria-label="Theme">
								{#each THEME_MODES as mode (mode)}
									{@const on = theme.mode === mode}
									<!-- The same row as a tool in the folder beside it: the glyph, the
									     label, then the state. The chosen mode takes the pale blue of a
									     selected element and a check, so it never rests on colour alone. -->
									<button
										type="button"
										role="menuitemradio"
										aria-checked={on}
										onclick={() => chooseTheme(mode)}
										class="yk-menu__item {on
											? 'bg-[color:var(--yk-action-tint)] font-semibold text-action'
											: ''}"
									>
										<span class="yk-menu__icon"><Icon name={THEME_ICON[mode]} size={16} /></span>
										<span class="yk-menu__label">{THEME_LABEL[mode]}</span>
										{#if on}
											<span class="yk-menu__icon text-inherit">
												<Icon name="check" size={16} />
											</span>
										{/if}
									</button>
								{/each}
							</div>
						</div>
					{/if}
				</div>
				<!-- Right anchor: the GitHub link, as a secondary button. -->
				<a
					href="https://github.com/youkyi/pki-toolbox"
					target="_blank"
					rel="noopener noreferrer"
					class="yk-btn yk-btn--sm hidden sm:inline-grid"
				>
					<span class="yk-btn__icon"><Icon name="github" size={16} /></span> GitHub
				</a>
				<!-- Mobile menu toggle: an icon-only secondary button, named by aria-label. -->
				<button
					type="button"
					onclick={() => (mobileOpen = !mobileOpen)}
					class="yk-btn yk-btn--icon lg:hidden"
					aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
					aria-expanded={mobileOpen}
				>
					<span class="yk-btn__icon"><Icon name={mobileOpen ? 'close' : 'menu'} size={16} /></span>
				</button>
			</div>
		</div>

		<!-- Mobile stacked menu. Inside the nav landmark, and capped to the space
		     left under the bar so the last categories stay reachable in landscape. -->
		{#if mobileOpen}
			<div
				class="max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-t border-line px-4 py-3 lg:hidden"
			>
				{#each categories as category (category.id)}
					{@const list = toolsByCategory(category.id)}
					{#if list.length}
						<!-- The charter's labelled divider: the category in mono capitals, the
						     hairline running out of it. -->
						<p class="yk-divider yk-divider--labelled mt-4 mb-1 first:mt-0">
							<span class="yk-divider__label">{category.label}</span>
							<span class="yk-divider__line"></span>
						</p>
						<ul class="space-y-1">
							{#each list as tool (tool.slug)}
								{@const isCurrent = current === `/${tool.slug}`}
								<li>
									<!-- The same row and the same pill as the desktop folder: one
									     marker for "you are here" across the whole bar. -->
									<a
										href="/{tool.slug}"
										aria-current={isCurrent ? 'page' : undefined}
										class="yk-menu__item {isCurrent
											? 'bg-[color:var(--yk-action-tint)] font-semibold text-action'
											: ''}"
									>
										<span class="yk-menu__icon {isCurrent ? 'text-inherit' : ''}">
											<Icon name={tool.icon} size={16} />
										</span>
										<span class="yk-menu__label">{tool.name}</span>
									</a>
								</li>
							{/each}
						</ul>
					{/if}
				{/each}
			</div>
		{/if}
	</nav>
</div>
