/**
 * How a CRL's nextUpdate relates to now, in words for the decode page.
 *
 * Overdue is decided on milliseconds, never on rounded days: a CRL one minute
 * past its nextUpdate is stale, and rounding would call it current for up to
 * twelve hours. Hours are shown for the first two days so a fresh lapse reads
 * as one.
 */
import type { DecodedCrl } from './crl';
import { isValidDate } from './format';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const count = (n: number, unit: string) =>
	`${new Intl.NumberFormat('en').format(n)} ${unit}${n === 1 ? '' : 's'}`;

export function crlFreshness(
	crl: Pick<DecodedCrl, 'nextUpdate'>,
	now: Date
): { note: string; overdue: boolean } {
	if (!crl.nextUpdate) return { note: 'no next update announced', overdue: false };
	// An Invalid Date compares false both ways and would read as current.
	if (!isValidDate(crl.nextUpdate)) return { note: 'unreadable', overdue: false };
	const ms = crl.nextUpdate.getTime() - now.getTime();

	if (ms < 0) {
		const hours = Math.floor(-ms / HOUR_MS);
		const note =
			hours < 1
				? 'overdue by less than 1 hour'
				: hours < 48
					? `overdue by ${count(hours, 'hour')}`
					: `overdue by ${count(Math.floor(hours / 24), 'day')}`;
		return { note, overdue: true };
	}

	// "due today" for a deadline minutes away would hide how close it is.
	const note =
		ms < HOUR_MS
			? 'due in less than 1 hour'
			: ms < DAY_MS
				? 'due today'
				: `in ${count(Math.floor(ms / DAY_MS), 'day')}`;
	return { note, overdue: false };
}
