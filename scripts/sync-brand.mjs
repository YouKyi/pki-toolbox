#!/usr/bin/env node
// Copies the youkyi identity from a youkyi-brand checkout into this repository:
// the tokens, the design system blocks pki-toolbox uses, the fonts and the logo.
// Usage: node scripts/sync-brand.mjs <path-to-youkyi-brand>
// The checkout should sit on a release tag; its `git describe` is written into
// each copied stylesheet so a reader knows which version is vendored.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const brand = process.argv[2];
if (!brand) {
	console.error('usage: node scripts/sync-brand.mjs <path-to-youkyi-brand>');
	process.exit(1);
}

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

const version = execFileSync('git', ['-C', brand, 'describe', '--tags', '--always', '--dirty'], {
	encoding: 'utf8'
}).trim();
const header = (source) =>
	`/* Copied from youkyi-brand ${version}, ${source}.\n   Do not edit here: run scripts/sync-brand.mjs against a youkyi-brand checkout. */\n`;
const out = (name) => join('src/lib/styles', name);

writeFileSync(
	out('youkyi-tokens.css'),
	header('tokens/tokens.css') + readFileSync(join(brand, 'tokens/tokens.css'), 'utf8')
);

const bundle = readFileSync(join(brand, 'design-system/project/components/bundle.css'), 'utf8');
const parts = BLOCKS.map((name) => {
	const start = bundle.indexOf(`/* @block ${name} `);
	if (start < 0) throw new Error(`block not found in bundle.css: ${name}`);
	const end = bundle.indexOf('/* @endblock */', start);
	return bundle.slice(start, end + '/* @endblock */'.length);
});
writeFileSync(
	out('youkyi-components.css'),
	header(`design-system/project/components/bundle.css, blocks: ${BLOCKS.join(', ')}`) +
		parts.join('\n\n') +
		'\n'
);

for (const font of [
	'inter-400',
	'inter-500',
	'inter-600',
	'ibm-plex-mono-400',
	'ibm-plex-mono-500'
])
	copyFileSync(
		join(brand, `design-system/project/fonts/${font}.woff2`),
		`static/fonts/${font}.woff2`
	);
for (const logo of ['logo-encre.svg', 'logo-blanc.svg'])
	copyFileSync(join(brand, 'assets/logo', logo), join('static/brand', logo));

console.log(`youkyi-brand ${version}: tokens, ${BLOCKS.length} blocks, fonts and logo copied.`);
