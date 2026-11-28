/**
 * Certificate Revocation List decoding, via `@peculiar/x509`'s `X509Crl`.
 */
// @peculiar/x509 v2 requires a Reflect metadata polyfill on the consumer side.
import '@abraham/reflection';
import { X509Crl } from '@peculiar/x509';
import * as asn1js from 'asn1js';
import { humanSignatureAlgorithm, formatSerial, isValidDate } from './format';
import { assertInputSize, pemToX509Der } from './pem';

/** RFC 5280 §5.3.1 revocation reason codes. */
const CRL_REASONS: Record<number, string> = {
	0: 'Unspecified',
	1: 'Key compromise',
	2: 'CA compromise',
	3: 'Affiliation changed',
	4: 'Superseded',
	5: 'Cessation of operation',
	6: 'Certificate hold',
	8: 'Removed from CRL',
	9: 'Privilege withdrawn',
	10: 'AA compromise'
};

export type CrlEntry = {
	serialNumber: string;
	revocationDate: Date;
	reason: string;
};

export type DecodedCrl = {
	kind: 'crl';
	issuer: string;
	thisUpdate: Date;
	nextUpdate: Date | null;
	/**
	 * Times that decoded to an Invalid Date (asn1js does not reject every
	 * malformed time). Such a field is present but carries no instant: it must
	 * not read as current, nor as absent.
	 */
	unusableDates: ('thisUpdate' | 'nextUpdate')[];
	signatureAlgorithm: string;
	entryCount: number;
	entries: CrlEntry[];
};

/**
 * Counts the revokedCertificates entries straight from the DER. asn1-schema
 * 3.0.0 binds an absent optional nextUpdate to the next SEQUENCE, so a CRL
 * without nextUpdate loses every revoked entry and reads as "0 revoked".
 * Walks TBSCertList by position (RFC 5280 §5.1): optional version INTEGER,
 * signature, issuer, thisUpdate, optional nextUpdate Time, then the optional
 * revokedCertificates SEQUENCE (crlExtensions is [0], never a SEQUENCE).
 */
function rawRevokedCount(der: ArrayBuffer): number {
	const tbs = (asn1js.fromBER(der).result as asn1js.Sequence).valueBlock
		.value[0] as asn1js.Sequence;
	const fields = tbs.valueBlock.value;
	let i = fields[0] instanceof asn1js.Integer ? 4 : 3;
	// GeneralizedTime extends UTCTime in asn1js, so this matches either Time.
	if (fields[i] instanceof asn1js.UTCTime) i++;
	const revoked = fields[i];
	return revoked instanceof asn1js.Sequence ? revoked.valueBlock.value.length : 0;
}

/** Decode a PEM (or DER-wrapped) X.509 Certificate Revocation List. */
export function decodeCrl(input: string): DecodedCrl {
	assertInputSize(input);

	let crl: X509Crl;
	try {
		crl = new X509Crl(pemToX509Der(input));
	} catch (e) {
		throw new Error(
			`This does not look like an X.509 CRL (${e instanceof Error ? e.message : String(e)}).`,
			{ cause: e }
		);
	}

	const rawCount = rawRevokedCount(crl.rawData);
	if (rawCount !== crl.entries.length) {
		throw new Error(
			`This CRL lists ${rawCount} revoked certificate(s) but only ${crl.entries.length} could be decoded (a CRL without nextUpdate is not decoded reliably). Refusing to show an incomplete revocation list.`
		);
	}

	const entries: CrlEntry[] = crl.entries.map((entry) => {
		// A missing reason extension is distinct from reason code 0 (unspecified).
		const code = entry.reason as number | undefined;
		return {
			serialNumber: formatSerial(entry.serialNumber),
			revocationDate: entry.revocationDate,
			reason:
				code === undefined
					? 'None (not specified in the CRL)'
					: (CRL_REASONS[code] ?? `Code ${code}`)
		};
	});

	const nextUpdate = crl.nextUpdate ?? null;
	const unusableDates: DecodedCrl['unusableDates'] = [];
	if (!isValidDate(crl.thisUpdate)) unusableDates.push('thisUpdate');
	if (nextUpdate && !isValidDate(nextUpdate)) unusableDates.push('nextUpdate');

	return {
		kind: 'crl',
		issuer: crl.issuer,
		thisUpdate: crl.thisUpdate,
		nextUpdate,
		unusableDates,
		signatureAlgorithm: humanSignatureAlgorithm(crl.signatureAlgorithm),
		entryCount: entries.length,
		entries
	};
}
