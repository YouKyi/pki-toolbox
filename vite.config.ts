import adapter from '@sveltejs/adapter-static';
import { defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// Fully static output served by nginx, no Node runtime in production.
			// Every route is prerendered (see +layout.ts), so no SPA fallback is
			// needed; nginx handles deep links via `try_files`.
			adapter: adapter({
				pages: 'build',
				assets: 'build',
				precompress: false,
				strict: true
			}),

			// Content-Security-Policy is emitted by SvelteKit as a <meta> tag on every
			// prerendered page. `mode: 'hash'` hashes the inline hydration bootstrap
			// script so it is allowed without 'unsafe-inline'. nginx and vercel.json must
			// NOT send a fuller CSP header: the browser would enforce both policies and
			// block the bootstrap. `frame-ancestors` cannot be set via <meta>, so they
			// send a header CSP limited to `frame-ancestors 'none'` (plus X-Frame-Options).
			csp: {
				mode: 'hash',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:'],
					'font-src': ['self'],
					// The app is 100% client-side and makes no network requests; deny all.
					'connect-src': ['none'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self']
				}
			}
		})
	],
	server: {
		// Artefacts de sortie : les surveiller fait recharger le dev server en
		// boucle dès qu'un build ou une campagne Playwright tourne en parallèle.
		watch: { ignored: ['**/build/**', '**/test-results/**', '**/playwright-report/**'] }
	},
	test: {
		expect: { requireAssertions: true },
		// `pnpm test:coverage`: the PKI layer and the lib helpers; components and
		// routes are exercised by the Playwright suite instead.
		coverage: {
			provider: 'v8',
			include: ['src/lib/**/*.ts'],
			reporter: ['text', 'text-summary', 'json-summary', 'html', 'cobertura'],
			thresholds: { 100: true }
		},
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['tests/**/*.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
