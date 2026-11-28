<script lang="ts">
	import { requireTool } from '#lib/tools.js';
	import { createDecodeFlow } from '#lib/decodeFlow.svelte.js';
	import { decodeCrl, type DecodedCrl } from '#lib/pki/crl.js';
	import { crlFreshness } from '#lib/pki/crl-freshness.js';
	import { formatDate, isoDate } from '#lib/pki/format.js';
	import { TEST_CRL } from '#lib/samples.js';
	import ToolHeader from '#lib/components/ToolHeader.svelte';
	import PemInput from '#lib/components/PemInput.svelte';
	import DecodeError from '#lib/components/DecodeError.svelte';
	import CarryTo from '#lib/components/CarryTo.svelte';
	import StatusLine from '#lib/components/StatusLine.svelte';
	import ResultBoundary from '#lib/components/ResultBoundary.svelte';
	import RowList from '#lib/components/RowList.svelte';
	import Badge from '#lib/components/Badge.svelte';
	import VerdictBand from '#lib/components/VerdictBand.svelte';

	const tool = requireTool('decode-crl');

	const MAX_ROWS = 250;

	/** The issuer's CN if the DN carries one; the whole DN is for the rows below. */
	const issuerName = (c: DecodedCrl) => /CN=([^,]+)/.exec(c.issuer)?.[1]?.trim() ?? c.issuer;

	const revoked = (c: DecodedCrl) =>
		c.entryCount === 1 ? '1 revoked certificate' : `${c.entryCount} revoked certificates`;

	/**
	 * A CRL past its next update is stale, and a stale CRL is the reason someone
	 * opens this tool at 2am. The band says so before the entry table does.
	 */
	const freshness = (c: DecodedCrl) => crlFreshness(c, new Date());

	const flow = createDecodeFlow({
		run: (input) => decodeCrl(input),
		summary: (c) => `${issuerName(c)} · revocation list`,
		announce: (c) => `Revocation list decoded: ${revoked(c)}, next update ${freshness(c).note}`
	});
</script>

<svelte:head><title>{tool.name}, PKI-Toolbox</title></svelte:head>

<ToolHeader {tool} />

<PemInput
	bind:value={flow.input}
	bind:collapsed={flow.collapsed}
	invalid={Boolean(flow.error)}
	errorId={flow.errorId}
	summary={flow.summary}
	loading={flow.loading}
	ondecode={() => flow.decode()}
	decodeLabel="Decode the CRL"
	derLabel="X509 CRL"
	example={TEST_CRL}
	placeholder="Paste a CRL here (-----BEGIN X509 CRL-----)…"
/>

<div bind:this={flow.region} id="result" tabindex="-1" class="mt-6 space-y-4 outline-none">
	<StatusLine message={flow.status} />
	<ResultBoundary {flow}>
		{#if flow.error}
			<DecodeError
				id={flow.errorId}
				title={flow.failureLabel}
				message={flow.error}
				input={flow.input}
				current={tool.slug}
			/>
		{/if}

		{#if flow.result}
			{@const crl = flow.result}
			{@const fresh = freshness(crl)}
			<article class="yk-card block overflow-hidden p-0">
				{#snippet crlBadges()}
					{#if crl.unusableDates.length}<Badge tone="expired">Invalid dates</Badge>
					{:else if fresh.overdue}<Badge tone="expired">Overdue</Badge>
					{:else if crl.nextUpdate}<Badge tone="valid">Current</Badge>{/if}
				{/snippet}
				<VerdictBand
					icon="ban"
					title={issuerName(crl)}
					lead="Next update"
					value={crl.nextUpdate ? formatDate(crl.nextUpdate) : 'not announced'}
					datetime={isoDate(crl.nextUpdate)}
					note={fresh.note}
					meta={`${revoked(crl)} · issued ${formatDate(crl.thisUpdate)}`}
					badges={crlBadges}
				/>
				<div class="px-5 py-4">
					<RowList
						rows={[
							{ label: 'Issuer', value: crl.issuer, mono: true },
							{ label: 'Signature algorithm', value: crl.signatureAlgorithm },
							{ label: 'Issued on', value: formatDate(crl.thisUpdate), mono: true },
							{
								label: 'Next update',
								value: crl.nextUpdate ? formatDate(crl.nextUpdate) : '-',
								mono: true
							}
						]}
					/>
				</div>
			</article>

			{#if crl.entries.length}
				<!-- The charter's report table (`Table`), on a card, scrolling in its
				     card below 640px: mono label headers, light hairlines between rows,
				     serials and dates in mono. -->
				<div class="yk-card block">
					<div class="yk-table-scroll">
						<table class="yk-table">
							<thead>
								<tr>
									<th class="whitespace-nowrap">Serial number</th>
									<th class="whitespace-nowrap">Revocation date</th>
									<th class="whitespace-nowrap">Reason</th>
								</tr>
							</thead>
							<tbody>
								{#each crl.entries.slice(0, MAX_ROWS) as entry, i (i)}
									<tr>
										<td class="yk-table__mono break-all whitespace-normal tabular-nums">
											{entry.serialNumber}
										</td>
										<td class="yk-table__mono tabular-nums">{formatDate(entry.revocationDate)}</td>
										<td>{entry.reason}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					{#if crl.entries.length > MAX_ROWS}
						<p class="mt-3 text-xs text-ink-3">
							{crl.entries.length - MAX_ROWS} additional entr{crl.entries.length - MAX_ROWS > 1
								? 'ies'
								: 'y'} not shown.
						</p>
					{/if}
				</div>
			{/if}
		{/if}

		<!-- The answer first, then what else can be asked of the same artefact. -->
		{#if flow.result}
			<CarryTo artefact={flow.input} current={tool.slug} />
		{/if}
	</ResultBoundary>
</div>
