<script lang="ts">
	import { tick } from 'svelte';
	import { requireTool } from '#lib/tools.js';
	import { revealResult } from '#lib/reveal.js';
	import { importCa, issueCertificate, type CaContext } from '#lib/pki/sign.js';
	import {
		generateSelfSigned,
		assertNoControlChars,
		KEY_ALGORITHM_LABELS,
		type KeyAlgorithmChoice
	} from '#lib/pki/generate.js';
	import { decodeCsr, decodeCertificate, type DecodedCertificate } from '#lib/pki/parse.js';
	import { isoDate } from '#lib/pki/format.js';
	import type { IssuedCertificate } from '#lib/pki/sign.js';
	import ToolHeader from '#lib/components/ToolHeader.svelte';
	import PemInput from '#lib/components/PemInput.svelte';
	import PemOutput from '#lib/components/PemOutput.svelte';
	import CertCard from '#lib/components/CertCard.svelte';
	import Alert from '#lib/components/Alert.svelte';
	import StatusLine from '#lib/components/StatusLine.svelte';
	import Icon from '#lib/components/Icon.svelte';

	const tool = requireTool('sign-certificate');

	const algorithms = Object.entries(KEY_ALGORITHM_LABELS) as [KeyAlgorithmChoice, string][];
	const inputClass =
		'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:ring-2 focus:ring-teal-500/40 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

	// --- CA material ---
	let caCertPem = $state('');
	let caKeyPem = $state('');
	let ca = $state<CaContext | null>(null);
	let caError = $state('');
	let caLoading = $state(false);
	/**
	 * The two CA fields are one input: a certificate without its key proves
	 * nothing here, and a single button validates the pair. So they fold and
	 * unfold together, on the same flag, once the pair has been accepted.
	 */
	let caFolded = $state(false);

	/** The CA's CN if the DN carries one; the alert below still shows the whole DN. */
	const caName = (c: CaContext) => /CN=([^,]+)/.exec(c.cert.subject)?.[1]?.trim() ?? c.cert.subject;

	async function loadCa() {
		caLoading = true;
		caError = '';
		try {
			ca = await importCa(caCertPem, caKeyPem);
			caFolded = true;
		} catch (e) {
			caError = e instanceof Error ? e.message : String(e);
			caFolded = false;
		} finally {
			caLoading = false;
		}
	}

	let generatingCa = $state(false);

	/**
	 * Every other tool ships a sample to try it on. This one cannot: a CA
	 * certificate is useless here without its private key, and a private key
	 * shipped in the bundle would be the same one for every reader. So the
	 * example is generated in the page instead, and dies with the tab.
	 */
	async function generateTestCa() {
		generatingCa = true;
		caError = '';
		try {
			const generated = await generateSelfSigned({
				commonName: 'Toolbox Test CA',
				organization: 'youkyi',
				keyAlgorithm: 'ec-p256',
				validityDays: 3650,
				sans: [],
				isCa: true
			});
			caCertPem = generated.certificatePem;
			caKeyPem = generated.privateKeyPem;
			// Filling the two fields invalidates the loaded CA through the effect
			// below. Let it run before importing, or it would wipe what we import.
			await tick();
			await loadCa();
		} catch (e) {
			caError = e instanceof Error ? e.message : String(e);
		} finally {
			generatingCa = false;
		}
	}

	// --- Subject ---
	let mode = $state<'generate' | 'csr'>('generate');
	let csrPem = $state('');
	let csrError = $state('');
	let csrFolded = $state(false);
	let csrName = $state('');
	let commonName = $state('service.internal');
	let organization = $state('');
	let country = $state('');
	let keyAlgorithm = $state<KeyAlgorithmChoice>('ec-p256');
	let validityDays = $state(365);
	let sansText = $state('service.internal');
	let isCa = $state(false);

	async function readCsr() {
		csrError = '';
		try {
			const csr = await decodeCsr(csrPem);
			const part = (key: string) => csr.subjectParts.find((p) => p.key === key)?.value ?? '';
			const dnsNames = csr.subjectAltNames
				.filter((s) => s.type.toLowerCase().includes('dns'))
				.map((s) => s.value);
			// A single-line input cannot display a line feed, yet the state behind
			// it keeps one: refuse such a CSR rather than pre-fill a name the
			// operator cannot see.
			assertNoControlChars('CSR Common Name (CN)', part('CN'));
			assertNoControlChars('CSR Organization (O)', part('O'));
			assertNoControlChars('CSR Country (C)', part('C'));
			for (const name of dnsNames) assertNoControlChars('CSR DNS Subject Alternative Name', name);
			csrFolded = true;
			commonName = part('CN');
			organization = part('O');
			country = part('C');
			sansText = dnsNames.join(', ');
			csrName = commonName;
		} catch (e) {
			csrError = e instanceof Error ? e.message : String(e);
			csrFolded = false;
		}
	}

	// --- Result ---
	/** The issued certificate, decoded so its names can be checked against the form. */
	let result = $state<(IssuedCertificate & { cert: DecodedCertificate }) | null>(null);
	let signError = $state('');
	let signing = $state(false);
	let resultRegion: HTMLDivElement | undefined = $state();

	/** One sentence for assistive technology; the blocks below carry the detail. */
	const status = $derived(
		signError
			? `Signing failed: ${signError}`
			: result
				? `Certificate issued for ${commonName}, signed by the loaded CA`
				: ''
	);

	// Editing the CA material invalidates the previously loaded CA and any
	// previously issued result, which was signed by the old CA.
	$effect(() => {
		void caCertPem;
		void caKeyPem;
		ca = null;
		caError = '';
		result = null;
		signError = '';
	});

	async function sign() {
		if (!ca) return;
		signing = true;
		signError = '';
		result = null;
		try {
			const issued = await issueCertificate(ca, {
				commonName,
				organization,
				country,
				validityDays,
				// A single-line field: commas are the only separator it can show.
				sans: sansText.split(','),
				isCa,
				subject: mode === 'csr' ? { kind: 'csr', csrPem } : { kind: 'generate', keyAlgorithm }
			});
			result = { ...issued, cert: await decodeCertificate(issued.certificatePem) };
			await tick();
			revealResult(resultRegion);
		} catch (e) {
			signError = e instanceof Error ? e.message : String(e);
		} finally {
			signing = false;
		}
	}
</script>

<svelte:head><title>{tool.name}, PKI-Toolbox</title></svelte:head>

<ToolHeader {tool} />

<!-- Block 1: CA material -->
<section
	class="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
>
	<h2 class="mb-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
		1. Certificate authority
	</h2>
	<div class="grid gap-4 lg:grid-cols-2">
		<div>
			<p class="mb-2 text-sm font-medium text-slate-600 dark:text-slate-300">CA certificate</p>
			<PemInput
				bind:value={caCertPem}
				bind:collapsed={caFolded}
				summary={ca ? caName(ca) : ''}
				derLabel="CERTIFICATE"
				accept=".pem,.crt,.cer,.der"
			/>
		</div>
		<div>
			<p class="mb-2 text-sm font-medium text-slate-600 dark:text-slate-300">
				CA private key (unencrypted PKCS#8)
			</p>
			<!-- The recap names the field and nothing else. A private key is the one
			     artefact whose content must never be read back to the screen, so the
			     summary is a constant; the size shown beside it comes from the input
			     itself, not from anything parsed out of the key. -->
			<PemInput
				bind:value={caKeyPem}
				bind:collapsed={caFolded}
				acceptsPrivateKey
				summary="CA private key"
				derLabel="PRIVATE KEY"
				accept=".pem,.key,.der"
			/>
		</div>
	</div>

	<div class="mt-4 flex flex-wrap items-center gap-2">
		<button
			type="button"
			onclick={loadCa}
			disabled={caLoading || !caCertPem.trim() || !caKeyPem.trim()}
			class="yk-pressable inline-flex items-center gap-2 rounded-lg bg-teal-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 max-sm:min-h-11 dark:bg-teal-400 dark:text-[color:var(--yk-on-accent)] dark:hover:bg-teal-300"
		>
			<Icon name={caLoading ? 'clock' : 'shield'} size={16} />
			{caLoading ? 'Loading…' : 'Load the CA'}
		</button>

		<!-- The dry run this tool was missing: no CA of your own to paste, and the
		     page hands you a throwaway one so the rest can be tried at once. -->
		<button
			type="button"
			onclick={generateTestCa}
			disabled={generatingCa || caLoading}
			class="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-500 transition hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-50 max-sm:min-h-11 dark:text-slate-400 dark:hover:text-teal-400"
		>
			<Icon name={generatingCa ? 'clock' : 'stamp'} size={16} />
			{generatingCa ? 'Generating…' : 'Generate a test CA'}
		</button>
	</div>
	<p class="mt-2 text-xs text-ink-3">
		The test CA is a P-256 key pair generated in this page, valid ten years, for trying the tool. It
		is stored nowhere and dies with the tab; never issue anything real with it.
	</p>

	<div class="mt-3 space-y-3" aria-live="polite">
		{#if caError}
			<Alert variant="error" title="CA import failed">{caError}</Alert>
		{/if}
		{#if ca}
			<Alert variant="info" title="CA loaded">
				{ca.cert.subject}, valid until {isoDate(ca.cert.notAfter)?.slice(0, 10) ??
					'an unreadable date'}
			</Alert>
			{#each ca.warnings as warning (warning)}
				<Alert variant="warn" title="Warning">{warning}</Alert>
			{/each}
		{/if}
	</div>
</section>

<!-- Block 2: subject -->
<section
	class="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
>
	<h2 class="mb-3 text-sm font-semibold text-slate-700 dark:text-slate-200">2. Subject</h2>

	<div
		class="mb-4 inline-flex rounded-lg border border-slate-300 p-0.5 text-sm dark:border-slate-700"
		role="tablist"
		aria-label="Subject key source"
	>
		{#each [{ id: 'generate', label: 'New key pair' }, { id: 'csr', label: 'Sign a CSR' }] as m (m.id)}
			<button
				type="button"
				role="tab"
				aria-selected={mode === m.id}
				onclick={() => (mode = m.id as typeof mode)}
				class="rounded-md px-3 py-1.5 font-medium transition {mode === m.id
					? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-[color:var(--yk-on-accent)]'
					: 'text-slate-600 hover:bg-surface-2 dark:text-slate-300'}"
			>
				{m.label}
			</button>
		{/each}
	</div>

	{#if mode === 'csr'}
		<div class="mb-4">
			<p class="mb-2 text-sm font-medium text-slate-600 dark:text-slate-300">
				PKCS#10 request: its subject and DNS SANs pre-fill the form below; the form wins.
			</p>
			<PemInput
				bind:value={csrPem}
				bind:collapsed={csrFolded}
				summary={csrName ? `${csrName} · signing request` : ''}
				derLabel="CERTIFICATE REQUEST"
				accept=".pem,.csr,.req,.der"
				decodeLabel="Read the CSR"
				ondecode={readCsr}
			/>
			{#if csrError}
				<div class="mt-3"><Alert variant="error" title="CSR error">{csrError}</Alert></div>
			{/if}
		</div>
	{/if}

	<div class="grid gap-4 sm:grid-cols-2">
		<label class="flex flex-col gap-1 text-sm">
			<span class="font-medium text-slate-600 dark:text-slate-300">Common Name (CN) *</span>
			<input bind:value={commonName} required aria-required="true" class={inputClass} />
		</label>
		<label class="flex flex-col gap-1 text-sm">
			<span class="font-medium text-slate-600 dark:text-slate-300">Organization (O)</span>
			<input bind:value={organization} class={inputClass} placeholder="(optional)" />
		</label>
		<label class="flex flex-col gap-1 text-sm">
			<span class="font-medium text-slate-600 dark:text-slate-300">Country (C)</span>
			<input bind:value={country} class={inputClass} placeholder="FR" maxlength="2" />
		</label>
		{#if mode === 'generate'}
			<label class="flex flex-col gap-1 text-sm">
				<span class="font-medium text-slate-600 dark:text-slate-300">Key algorithm</span>
				<select bind:value={keyAlgorithm} class={inputClass}>
					{#each algorithms as [value, label] (value)}
						<option {value}>{label}</option>
					{/each}
				</select>
			</label>
		{/if}
		<label class="flex flex-col gap-1 text-sm">
			<span class="font-medium text-slate-600 dark:text-slate-300">Validity (days)</span>
			<input type="number" bind:value={validityDays} min="1" max="7300" class={inputClass} />
		</label>
		<label class="flex flex-col gap-1 text-sm">
			<span class="font-medium text-slate-600 dark:text-slate-300">
				Subject Alternative Names (DNS)
			</span>
			<input bind:value={sansText} class={inputClass} placeholder="service.internal" />
		</label>
	</div>

	<label class="mt-4 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
		<input
			type="checkbox"
			bind:checked={isCa}
			class="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500/40 dark:border-slate-600"
		/>
		Intermediate CA, Basic Constraints cA = true
	</label>

	<button
		type="button"
		onclick={sign}
		disabled={signing || !ca || !commonName.trim() || (mode === 'csr' && !csrPem.trim())}
		class="yk-pressable mt-5 inline-flex items-center gap-2 rounded-lg bg-teal-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-teal-400 dark:text-[color:var(--yk-on-accent)] dark:hover:bg-teal-300"
	>
		<Icon name={signing ? 'clock' : 'stamp'} size={16} />
		{signing ? 'Signing…' : 'Sign the certificate'}
	</button>
	{#if !ca}
		<p class="mt-2 text-xs text-ink-3">Load the CA first (step 1).</p>
	{/if}
</section>

<!-- Results -->
<div bind:this={resultRegion} id="result" tabindex="-1" class="mt-6 space-y-4 outline-none">
	<StatusLine message={status} />
	{#if signError}
		<Alert variant="error" title="Signing failed">{signError}</Alert>
	{/if}

	{#if result}
		{#each result.warnings as warning (warning)}
			<Alert variant="warn" title="Warning">{warning}</Alert>
		{/each}

		<!-- What was actually signed, read back from the certificate: the subject
		     and SANs to compare with the form above. -->
		<CertCard cert={result.cert} />

		<PemOutput title="Certificate (PEM)" value={result.certificatePem} filename="certificate.crt" />

		{#if result.privateKeyPem}
			<Alert variant="warn" title="Private key">
				Keep this private key in a safe place and never share it. It is shown only here and is
				stored nowhere.
			</Alert>
			<PemOutput
				title="Private key (PEM, PKCS#8)"
				value={result.privateKeyPem}
				filename="private-key.key"
			/>
		{/if}

		<PemOutput
			title="Fullchain (certificate + CA)"
			value={result.fullchainPem}
			filename="fullchain.pem"
		/>
	{/if}
</div>
