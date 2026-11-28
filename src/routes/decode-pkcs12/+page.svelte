<script lang="ts">
	import { requireTool } from '#lib/tools.js';
	import { createDecodeFlow } from '#lib/decodeFlow.svelte.js';
	import { decodePkcs12, type DecodedPkcs12 } from '#lib/pki/pkcs12.js';
	import { TEST_PKCS12, TEST_PKCS12_PASSWORD } from '#lib/samples.js';
	import ToolHeader from '#lib/components/ToolHeader.svelte';
	import PemInput from '#lib/components/PemInput.svelte';
	import CertCard from '#lib/components/CertCard.svelte';
	import DecodeError from '#lib/components/DecodeError.svelte';
	import CarryTo from '#lib/components/CarryTo.svelte';
	import StatusLine from '#lib/components/StatusLine.svelte';
	import ResultBoundary from '#lib/components/ResultBoundary.svelte';
	import Badge from '#lib/components/Badge.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import VerdictBand from '#lib/components/VerdictBand.svelte';

	const tool = requireTool('decode-pkcs12');

	/** Kept out of the flow: the keystore needs a second input the flow knows nothing about. */
	let password = $state('');

	/** A keystore is opened to find out what came out of it. */
	const contents = (k: DecodedPkcs12) =>
		[
			k.certificateCount === 1 ? '1 certificate' : `${k.certificateCount} certificates`,
			k.keyCount === 1 ? '1 private key' : `${k.keyCount} private keys`
		].join(', ');

	const flow = createDecodeFlow({
		run: (input) => decodePkcs12(input, password),
		summary: (k) => `PKCS#12 keystore · ${contents(k)}`,
		announce: (k) => `Keystore decrypted: ${contents(k)}`,
		failureLabel: 'Decryption failed'
	});

	function loadExample() {
		flow.input = TEST_PKCS12;
		password = TEST_PKCS12_PASSWORD;
	}
</script>

<svelte:head><title>{tool.name}, PKI-Toolbox</title></svelte:head>

<ToolHeader {tool} />

<div class="mb-4 flex flex-wrap items-end gap-3">
	<label class="yk-field w-64 max-w-full">
		<span class="yk-field__label">File password</span>
		<span class="yk-field__box">
			<input
				type="password"
				bind:value={password}
				autocomplete="off"
				placeholder="password…"
				class="yk-field__input"
			/>
		</span>
	</label>
	<button type="button" onclick={loadExample} class="yk-btn">
		<span class="yk-btn__icon"><Icon name="file-text" size={16} /></span> Load an example
	</button>
</div>

<PemInput
	bind:value={flow.input}
	bind:collapsed={flow.collapsed}
	invalid={Boolean(flow.error)}
	errorId={flow.errorId}
	summary={flow.summary}
	loading={flow.loading}
	ondecode={() => flow.decode()}
	decodeLabel="Decrypt"
	derLabel="PKCS12"
	placeholder="Import a .p12 / .pfx file, or paste its base64 content…"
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
			{@const store = flow.result}
			<article class="yk-card block overflow-hidden p-0">
				{#snippet p12Badges()}
					{#if store.integrityVerified}<Badge tone="valid">MAC verified</Badge>
					{:else}<Badge tone="warn">No integrity MAC</Badge>{/if}
				{/snippet}
				<VerdictBand
					icon="lock"
					title="PKCS#12 keystore"
					lead="Contains"
					value={contents(store)}
					meta={store.integrityVerified
						? 'Password correct, MAC integrity verified'
						: 'Content decrypted; this file carries no integrity MAC'}
					badges={p12Badges}
				/>
			</article>

			{#if store.keys.length}
				<div class="yk-card block">
					<h3 class="mb-2 flex"><span class="yk-card__kicker">Private keys</span></h3>
					<ul class="space-y-2">
						{#each store.keys as key, i (i)}
							<li class="flex flex-wrap items-center gap-2 text-sm">
								<Icon name="lock" size={16} class="text-ink-3" />
								<span class="font-medium text-ink">
									{key.friendlyName ?? '(no name)'}
								</span>
								{#if key.algorithm}<Badge tone="neutral" data>{key.algorithm}</Badge>{/if}
								{#if key.encrypted}<Badge tone="neutral">encrypted</Badge>{/if}
							</li>
						{/each}
					</ul>
					<p class="mt-2 text-xs text-ink-3">Private key material is never displayed.</p>
				</div>
			{/if}

			{#each store.certificates as cert, i (i)}
				<CertCard {cert} index={i} />
			{/each}
		{/if}

		<!-- The answer first, then what else can be asked of the same artefact. -->
		{#if flow.result}
			<CarryTo artefact={flow.input} current={tool.slug} />
		{/if}
	</ResultBoundary>
</div>
