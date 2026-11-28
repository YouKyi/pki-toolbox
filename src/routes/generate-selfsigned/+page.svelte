<script lang="ts">
	import { requireTool } from '#lib/tools.js';
	import {
		generateSelfSigned,
		KEY_ALGORITHM_LABELS,
		type KeyAlgorithmChoice
	} from '#lib/pki/generate.js';
	import { decodeCertificate, type DecodedCertificate } from '#lib/pki/parse.js';
	import ToolHeader from '#lib/components/ToolHeader.svelte';
	import CertCard from '#lib/components/CertCard.svelte';
	import Alert from '#lib/components/Alert.svelte';
	import StatusLine from '#lib/components/StatusLine.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PemOutput from '#lib/components/PemOutput.svelte';

	const tool = requireTool('generate-selfsigned');

	const algorithms = Object.entries(KEY_ALGORITHM_LABELS) as [KeyAlgorithmChoice, string][];

	let commonName = $state('example.local');
	let organization = $state('');
	let country = $state('');
	let keyAlgorithm = $state<KeyAlgorithmChoice>('ec-p256');
	let validityDays = $state(365);
	let sansText = $state('example.local, www.example.local');
	let isCa = $state(false);

	let result = $state<{
		cert: DecodedCertificate;
		certificatePem: string;
		privateKeyPem: string;
	} | null>(null);
	let error = $state('');
	let loading = $state(false);

	async function generate() {
		loading = true;
		error = '';
		result = null;
		try {
			const generated = await generateSelfSigned({
				commonName,
				organization,
				country,
				keyAlgorithm,
				validityDays,
				sans: sansText.split(','),
				isCa
			});
			const cert = await decodeCertificate(generated.certificatePem);
			result = { cert, ...generated };
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	/** One sentence for assistive technology; the card carries the detail. */
	const status = $derived(
		error
			? `Generation failed: ${error}`
			: result
				? `Certificate generated for ${commonName}, private key shown once below`
				: ''
	);
</script>

<svelte:head><title>{tool.name}, PKI-Toolbox</title></svelte:head>

<ToolHeader {tool} />

<!-- The charter's form: fields of the system, label above, 20px apart, two to a
     row where the width allows; a card around them as one self-contained block. -->
<div class="yk-card block">
	<div class="grid gap-5 sm:grid-cols-2">
		<label class="yk-field">
			<span class="yk-field__label">Common Name (CN) *</span>
			<span class="yk-field__box">
				<input
					bind:value={commonName}
					required
					aria-required="true"
					class="yk-field__input"
					placeholder="example.local"
				/>
			</span>
		</label>
		<label class="yk-field">
			<span class="yk-field__label">Organization (O)</span>
			<span class="yk-field__box">
				<input bind:value={organization} class="yk-field__input" placeholder="(optional)" />
			</span>
		</label>
		<label class="yk-field">
			<span class="yk-field__label">Country (C)</span>
			<span class="yk-field__box">
				<input bind:value={country} class="yk-field__input" placeholder="FR" maxlength="2" />
			</span>
		</label>
		<label class="yk-field">
			<span class="yk-field__label">Key algorithm</span>
			<span class="yk-field__box yk-select">
				<select bind:value={keyAlgorithm} class="yk-field__input yk-select__control">
					{#each algorithms as [value, label] (value)}
						<option {value}>{label}</option>
					{/each}
				</select>
				<svg
					class="yk-select__chevron"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
					focusable="false"
				>
					<path d="m6 9 6 6 6-6" />
				</svg>
			</span>
		</label>
		<label class="yk-field">
			<span class="yk-field__label">Validity (days)</span>
			<span class="yk-field__box">
				<input type="number" bind:value={validityDays} min="1" max="7300" class="yk-field__input" />
			</span>
		</label>
		<label class="yk-field">
			<span class="yk-field__label">Subject Alternative Names (DNS)</span>
			<span class="yk-field__box">
				<input
					bind:value={sansText}
					class="yk-field__input"
					placeholder="example.com, www.example.com"
				/>
			</span>
		</label>
	</div>

	<div class="mt-5">
		<label class="yk-check">
			<input type="checkbox" bind:checked={isCa} class="yk-check__input" />
			<span class="yk-check__box" aria-hidden="true">
				<svg
					class="yk-check__mark"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="3"
					stroke-linecap="round"
					stroke-linejoin="round"
					focusable="false"
				>
					<path class="yk-check__tick" d="m5 12 5 5 9-10" />
				</svg>
			</span>
			<span>Certificate authority (CA), Basic Constraints cA = true</span>
		</label>
	</div>

	<div class="mt-6">
		<button
			type="button"
			onclick={generate}
			disabled={loading || !commonName.trim()}
			class="yk-btn yk-btn--primary"
		>
			<span class="yk-btn__icon"><Icon name={loading ? 'clock' : 'sparkles'} size={16} /></span>
			{loading ? 'Generating…' : 'Generate the certificate'}
		</button>
	</div>
	<p class="mt-2 text-xs text-ink-3">
		The key pair is generated locally via WebCrypto, the private key never leaves this page.
	</p>
</div>

<div id="result" class="mt-6 space-y-4">
	<StatusLine message={status} />
	{#if error}
		<Alert variant="error" title="Generation failed">{error}</Alert>
	{/if}

	{#if result}
		<CertCard cert={result.cert} />

		<PemOutput title="Certificate (PEM)" value={result.certificatePem} filename="certificate.crt" />

		<Alert variant="warn" title="Private key">
			Keep this private key in a safe place and never share it. It is shown only here and is stored
			nowhere.
		</Alert>

		<PemOutput
			title="Private key (PEM, PKCS#8)"
			value={result.privateKeyPem}
			filename="private-key.key"
		/>
	{/if}
</div>
