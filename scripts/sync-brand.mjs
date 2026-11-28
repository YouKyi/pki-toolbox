#!/usr/bin/env node
// Copies the youkyi identity from a youkyi-brand checkout into this repository:
// the tokens, the design system blocks pki-toolbox uses, the fonts and the logo.
// Usage: node scripts/sync-brand.mjs <path-to-youkyi-brand> [--allow-dirty]
//
// Every source is read and checked before anything is written, so a missing
// block, font or logo leaves the repository as it was. The checkout should sit
// on a release tag; its `git describe` is written into each copied stylesheet,
// and a checkout with local changes is refused unless --allow-dirty is given.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';

const args = process.argv.slice(2);
const allowDirty = args.includes('--allow-dirty');
const brandArg = args.find((arg) => !arg.startsWith('--'));
if (!brandArg) {
	console.error('usage: node scripts/sync-brand.mjs <path-to-youkyi-brand> [--allow-dirty]');
	process.exit(1);
}
const brand = resolve(brandArg);
// Paths in this repository resolve from the script, not from the shell's cwd.
const root = resolve(import.meta.dirname, '..');

// Design system blocks in use. Add a block here before using its classes.
const BLOCKS = [
	'btn',
	'field',
	'card',
	'check',
	'divider',
	'marker',
	'alert',
	'badge',
	'code',
	'codeblock',
	'textarea',
	'select',
	'nav',
	'site-footer',
	'layout',
	'tabs',
	'menu',
	'keyvalue',
	'meta',
	'table',
	'kbd',
	'upload',
	'forced-colors'
];
const FONTS = ['inter-400', 'inter-500', 'inter-600', 'ibm-plex-mono-400', 'ibm-plex-mono-500'];
const LOGOS = ['logo-encre.svg', 'logo-blanc.svg'];

const fail = (message) => {
	console.error(`sync-brand: ${message}. Nothing was written.`);
	process.exit(1);
};

// ---- read and check every source ----
let version;
try {
	version = execFileSync('git', ['-C', brand, 'describe', '--tags', '--always', '--dirty'], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'ignore']
	}).trim();
} catch {
	fail(`${brand} is not a git checkout of youkyi-brand`);
}
if (version.endsWith('-dirty') && !allowDirty)
	fail(`youkyi-brand has local changes (${version}); commit them, or pass --allow-dirty`);

const read = (path) => {
	const full = join(brand, path);
	if (!existsSync(full)) fail(`missing in youkyi-brand: ${path}`);
	return readFileSync(full, 'utf8');
};
const tokens = read('tokens/tokens.css');
const bundle = read('design-system/project/components/bundle.css');

const END = '/* @endblock */';
const blocks = BLOCKS.map((name) => {
	const start = bundle.indexOf(`/* @block ${name} `);
	if (start < 0) fail(`block not found in bundle.css: ${name}`);
	const end = bundle.indexOf(END, start);
	if (end < 0) fail(`block without ${END} in bundle.css: ${name}`);
	return bundle.slice(start, end + END.length);
});

const copies = [
	...FONTS.map((font) => [
		join(brand, `design-system/project/fonts/${font}.woff2`),
		join(root, `static/fonts/${font}.woff2`)
	]),
	...LOGOS.map((logo) => [join(brand, 'assets/logo', logo), join(root, 'static/brand', logo)])
];
for (const [from] of copies) if (!existsSync(from)) fail(`missing in youkyi-brand: ${from}`);

// ---- write ----
const header = (source) =>
	`/* Copied from youkyi-brand ${version}, ${source}.\n   Do not edit here: run scripts/sync-brand.mjs against a youkyi-brand checkout. */\n`;
const outputs = [
	[join(root, 'src/lib/styles/youkyi-tokens.css'), header('tokens/tokens.css') + tokens],
	[
		join(root, 'src/lib/styles/youkyi-components.css'),
		header(`design-system/project/components/bundle.css, blocks: ${BLOCKS.join(', ')}`) +
			blocks.join('\n\n') +
			'\n'
	]
];
for (const [path] of [...outputs, ...copies.map(([, to]) => [to])])
	mkdirSync(dirname(path), { recursive: true });
for (const [path, content] of outputs) writeFileSync(path, content);
for (const [from, to] of copies) copyFileSync(from, to);

console.log(
	`youkyi-brand ${version}: tokens, ${BLOCKS.length} blocks, ${FONTS.length} fonts and ${LOGOS.length} logos copied.`
);
