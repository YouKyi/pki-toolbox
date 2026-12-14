import { test, expect } from '@playwright/test';
import { open } from './live';
import { PRIVATE_KEY } from './artefacts';

/**
 * Smoke suite for pki-toolbox: fast health check of the REAL static build
 * served by `pnpm preview` (adapter-static, prerender=true; see
 * playwright.config.ts). Covers the shell: home render, navigation, and theme
 * persistence. Feature coverage lives in tools.spec.ts.
 *
 * Selectors are functional contracts only (roles / accessible names / visible
 * text / the `.dark` <html> class). No reliance on Tailwind/DA classes or
 * colours, which change with the design.
 *
 * There is deliberately no loading screen to assert: the site is prerendered
 * and paints on the first frame, so nothing may gate the content behind a
 * timer. S1 asserts the shell is present immediately.
 */

test('S1 home renders with content on the first frame, title set', async ({ page }) => {
	await page.goto('/');

	await expect(page).toHaveTitle(/PKI-Toolbox/i);
	await expect(
		page.getByRole('heading', { name: /Decode a certificate without uploading it/, level: 1 })
	).toBeVisible();

	// No splash may cover the page: nothing fixed and full-viewport on top.
	expect(
		await page.evaluate(() =>
			Array.from(document.body.querySelectorAll('*')).some((el) => {
				const s = getComputedStyle(el as HTMLElement);
				return (
					s.position === 'fixed' &&
					(el as HTMLElement).clientHeight >= window.innerHeight &&
					s.visibility !== 'hidden' &&
					s.display !== 'none'
				);
			})
		)
	).toBe(false);

	// A couple of the ten "ready" tool cards must be present (nav links).
	await expect(page.getByRole('link', { name: 'Certificate decoder' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Self-signed certificate' })).toBeVisible();

	// The no-network claim is part of the sentence under the heading now, not an
	// eyebrow above it.
	await expect(page.getByText('Nothing you paste leaves the page.')).toBeVisible();

	// The page is an entry point before it is a directory: paste, and the
	// artefact names the tool it belongs to.
	const box = page.getByLabel('PKI artefact input');
	await expect(box).toBeVisible();
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await page.getByRole('button', { name: 'Load an example' }).click();
	await page.getByRole('button', { name: 'Open the right tool' }).click();
	await expect(page).toHaveURL(/\/decode-certificate$/);
	await expect(page.getByLabel('PKI artefact input')).toHaveValue(/BEGIN CERTIFICATE/);
	expect(new URL(page.url()).search).toBe('');

	// Nothing to route: the page says so rather than failing silently.
	await open(page, '/');
	await page.getByLabel('PKI artefact input').fill('not an artefact');
	await page.getByRole('button', { name: 'Open the right tool' }).click();
	await expect(page.getByText('Nothing recognisable in there')).toBeVisible();

	// A private key has no tool here, and the veil already says it: the action is
	// held back instead of answered with a second notice.
	await page.getByLabel('PKI artefact input').fill(PRIVATE_KEY);
	await expect(page.getByRole('button', { name: 'Open the right tool' })).toBeDisabled();
	await expect(page.getByText('A private key is in this box.')).toBeVisible();
});

test('S2 navigate home → tool → home, then a second full document load', async ({ page }) => {
	await open(page, '/');

	// Navigate via the home card (robust, unlike the hover-driven desktop menu).
	await page.getByRole('link', { name: 'Certificate decoder' }).click();
	await expect(page).toHaveURL(/\/decode-certificate$/);
	await expect(page.getByRole('heading', { name: 'Certificate decoder', level: 1 })).toBeVisible();

	// Back home via the brand link (accessible name "pki-toolbox").
	await page
		.getByRole('link', { name: /pki-toolbox/i })
		.first()
		.click();
	await expect(page).toHaveURL(/\/$/);
	await expect(
		page.getByRole('heading', { name: /Decode a certificate without uploading it/, level: 1 })
	).toBeVisible();

	// A second FULL document load lands directly on the tool, with no gate.
	await page.goto('/decode-certificate');
	await expect(page.getByRole('heading', { name: 'Certificate decoder', level: 1 })).toBeVisible();
	await expect(page.getByLabel('PKI artefact input')).toBeVisible();
});

test('S3 theme follows the OS until the reader chooses', async ({ page }) => {
	// An unset preference follows the operating system, so the test has to state
	// which system it is standing in rather than assume light.
	await page.emulateMedia({ colorScheme: 'dark' });
	await open(page, '/');
	await expect(page.locator('html')).toHaveClass(/dark/);
	expect(await page.evaluate(() => localStorage.getItem('pki-toolbox-theme'))).toBeNull();

	// The control states the mode, not the colour it resolves to.
	await expect(page.getByRole('button', { name: /Theme: Auto/ })).toBeVisible();

	// The OS changing mid-session moves the page with it, while no explicit
	// choice exists.
	await page.emulateMedia({ colorScheme: 'light' });
	await expect(page.locator('html')).not.toHaveClass(/dark/);
	await expect(page.getByRole('button', { name: /Theme: Auto/ })).toBeVisible();
});

test('S3b an explicit choice outranks the OS and survives a reload', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'light' });
	await open(page, '/');

	// Light, because the OS says so and nothing was chosen yet.
	await expect(page.locator('html')).not.toHaveClass(/dark/);

	// Open the menu and pick Dark: the mode is stated, checked, and persisted.
	await page.getByRole('button', { name: /Theme: Auto/ }).click();
	const menu = page.getByRole('menu', { name: 'Theme' });
	await expect(menu.getByRole('menuitemradio', { name: 'Auto' })).toHaveAttribute(
		'aria-checked',
		'true'
	);
	await menu.getByRole('menuitemradio', { name: 'Dark' }).click();

	await expect(page.locator('html')).toHaveClass(/dark/);
	await expect(page.getByRole('button', { name: /Theme: Dark/ })).toBeVisible();
	expect(await page.evaluate(() => localStorage.getItem('pki-toolbox-theme'))).toBe('dark');

	// The head pre-script re-applies .dark before hydration on reload.
	await page.reload();
	await expect(page.locator('html')).toHaveClass(/dark/);

	// And the OS flipping the other way no longer overrides that choice.
	await page.emulateMedia({ colorScheme: 'light' });
	await expect(page.locator('html')).toHaveClass(/dark/);
});
