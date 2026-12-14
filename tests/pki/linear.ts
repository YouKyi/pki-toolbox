import { expect } from 'vitest';

export function expectLinearGrowth(
	small: string,
	large: string,
	factor: number,
	run: (input: string) => void
) {
	// Compare growth, not duration, so a slow runner cannot fail the test.
	// Process CPU time ignores waiting for a busy CPU (the forks pool runs
	// one file per process); equal work per sample exposes both sizes to the
	// same noise; the best of interleaved samples drops what noise remains.
	const cpuMicros = (input: string, calls: number) => {
		const before = process.cpuUsage();
		for (let call = 0; call < calls; call++) {
			run(input);
		}
		const { user, system } = process.cpuUsage(before);
		return user + system;
	};
	let smallBest = Infinity;
	let largeBest = Infinity;
	for (let sample = 0; sample < 10; sample++) {
		smallBest = Math.min(smallBest, cpuMicros(small, factor));
		largeBest = Math.min(largeBest, cpuMicros(large, 1));
	}
	// Equal total input gives a ratio near 1 for linear work and 16 for quadratic work.
	expect(largeBest / smallBest).toBeLessThan(4);
}
