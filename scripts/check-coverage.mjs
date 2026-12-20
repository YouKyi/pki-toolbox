#!/usr/bin/env node
// Soft coverage gate for CI: reads coverage/coverage-summary.json (written by
// `pnpm test:coverage`) and exits 3 when any metric is below 100%. The CI test
// job allows exit code 3, so a coverage drop shows as a warning without
// blocking merge requests or releases; a failing test still fails the job.
// Usage: node scripts/check-coverage.mjs
import { readFileSync } from 'node:fs';

const METRICS = ['lines', 'statements', 'functions', 'branches'];
const { total } = JSON.parse(readFileSync('coverage/coverage-summary.json', 'utf8'));
const low = METRICS.filter((metric) => total[metric].pct < 100);
if (low.length > 0) {
	console.error(`Coverage below 100%: ${low.map((m) => `${m} ${total[m].pct}%`).join(', ')}`);
	process.exit(3);
}
console.log('Coverage: 100% on every metric.');
