<script lang="ts">
	import { requireTool } from '#lib/tools.js';
	import { createDecodeFlow } from '#lib/decodeFlow.svelte.js';
	import { decodeChain, type DecodedChain } from '#lib/pki/chain.js';
	import { TEST_CHAIN } from '#lib/samples.js';
	import ToolHeader from '#lib/components/ToolHeader.svelte';
	import PemInput from '#lib/components/PemInput.svelte';
	import CertCard from '#lib/components/CertCard.svelte';
	import Alert from '#lib/components/Alert.svelte';
	import DecodeError from '#lib/components/DecodeError.svelte';
	import CarryTo from '#lib/components/CarryTo.svelte';
	import StatusLine from '#lib/components/StatusLine.svelte';
	import ResultBoundary from '#lib/components/ResultBoundary.svelte';
	import Badge from '#lib/components/Badge.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import VerdictBand from '#lib/components/VerdictBand.svelte';

	const tool = requireTool('decode-chain');

	const length = (c: DecodedChain) =>
		c.links.length === 1 ? '1 certificate' : `${c.links.length} certificates`;

	/** The leaf is what the chain is actually about; it names the whole result. */
	const leafName = (c: DecodedChain) =>
		c.links[0]?.certificate.subjectParts.find((p) => p.key === 'CN')?.value ??
		c.links[0]?.certificate.subject ??
		'Certificate chain';

	const problemCount = (c: DecodedChain) =>
		c.problems.length === 1 ? '1 problem found' : `${c.problems.length} problems found`;

	/** What was checked, never more: there is no trust store behind this page. */
	const verdict = (c: DecodedChain) =>
		c.complete
			? 'ends in a self-signed CA certificate'
			: c.consistent
				? 'consistent up to the last certificate, root not included'
				: problemCount(c);

	const flow = createDecodeFlow({
		run: (input) => decodeChain(input),
		summary: (c) => `${leafName(c)} · chain of ${length(c)}`,
		announce: (c) => `Chain decoded: ${length(c)}, ${verdict(c)}. No trust store was consulted.`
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
	decodeLabel="Decode the chain"
	example={TEST_CHAIN}
	placeholder="Paste several concatenated PEM certificates here (leaf → … → root)…"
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
			{@const chain = flow.result}
			<!-- One question owns this tool: does the chain hold. The band answers it,
		     and the alert below stays only when there is something to fix. -->
			<article
				class="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
			>
				{#snippet chainBadges()}
					{#if chain.consistent}<Badge tone="valid">Consistent</Badge>
					{:else}<Badge tone="expired">Problems found</Badge>{/if}
				{/snippet}
				<VerdictBand
					icon="link"
					title={leafName(chain)}
					lead="Chain of"
					value={length(chain)}
					note={verdict(chain)}
					meta={chain.consistent
						? 'Signatures, CA flags, key usage, names, path lengths and dates checked. No trust store was consulted.'
						: 'No trust store was consulted.'}
					badges={chainBadges}
				/>
			</article>

			{#if chain.ignored > 0}
				<Alert variant="warn" title="Part of this paste was not read">
					{chain.ignored} PEM block{chain.ignored === 1 ? '' : 's'} of this paste {chain.ignored ===
					1
						? 'was'
						: 'were'} not read: not a certificate, or a label this tool does not recognise (labels are
					upper case, e.g. CERTIFICATE). The chain above does not cover {chain.ignored === 1
						? 'it'
						: 'them'}.
				</Alert>
			{/if}

			{#if !chain.consistent}
				<Alert variant="warn" title="This chain does not hold">
					<ul class="list-disc space-y-1 pl-5">
						{#each chain.problems as problem, i (i)}
							<li>{problem.message}</li>
						{/each}
					</ul>
					<p class="mt-2">Check the order of the certificates (leaf first, root last).</p>
				</Alert>
			{/if}

			<div class="space-y-0">
				{#each chain.links as link (link.index)}
					<CertCard cert={link.certificate} role={link.role} index={link.index} />

					{#if link.issuedByNext !== null}
						<div class="flex items-center gap-2 py-2 pl-5 text-sm">
							{#if link.issuedByNext}
								<span
									class="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"
								>
									<Icon name="check" size={16} />
									Signature verified: issued by certificate #{link.index + 2}
								</span>
							{:else}
								<span class="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
									<Icon name="close" size={16} />
									Signature not verified by certificate #{link.index + 2}
								</span>
							{/if}
						</div>
					{/if}
				{/each}
			</div>
		{/if}

		<!-- The answer first, then what else can be asked of the same artefact. -->
		{#if flow.result}
			<CarryTo artefact={flow.input} current={tool.slug} />
		{/if}
	</ResultBoundary>
</div>
