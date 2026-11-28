import { describe, expect, it } from 'vitest';
import { crlFreshness } from '../../src/lib/pki/crl-freshness';

const NOW = new Date('2030-01-01T12:00:00Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Freshness of a CRL whose nextUpdate is `offset` ms from NOW. */
const at = (offset: number) => crlFreshness({ nextUpdate: new Date(NOW.getTime() + offset) }, NOW);

describe('crlFreshness', () => {
	it.each([
		[DAY, 'in 1 day', false],
		[2 * DAY + HOUR, 'in 2 days', false],
		[2_327 * DAY + 8 * HOUR, 'in 2,327 days', false],
		[5 * HOUR, 'due today', false],
		[MIN, 'due in less than 1 hour', false],
		[0, 'due in less than 1 hour', false],
		[-MIN, 'overdue by less than 1 hour', true],
		[-HOUR, 'overdue by 1 hour', true],
		[-(11 * HOUR + 59 * MIN), 'overdue by 11 hours', true],
		[-(12 * HOUR + MIN), 'overdue by 12 hours', true],
		[-47 * HOUR, 'overdue by 47 hours', true],
		[-49 * HOUR, 'overdue by 2 days', true],
		[-3 * DAY, 'overdue by 3 days', true],
		[-1_500 * DAY, 'overdue by 1,500 days', true]
	])('nextUpdate %i ms from now: %s', (offset, note, overdue) => {
		expect(at(offset)).toEqual({ note, overdue });
	});

	it('says so when no next update is announced', () => {
		expect(crlFreshness({ nextUpdate: null }, NOW)).toEqual({
			note: 'no next update announced',
			overdue: false
		});
	});

	it('calls an Invalid Date unreadable, never current', () => {
		expect(crlFreshness({ nextUpdate: new Date(Number.NaN) }, NOW)).toEqual({
			note: 'unreadable',
			overdue: false
		});
	});
});
