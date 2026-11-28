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

<!-- Block 1: CA material. Each step is a self-contained card, titled like one. -->
<section class="yk-card block">
	<h2 class="yk-card__title mb-4">1. Certificate authority</h2>
	<div class="grid gap-5 lg:grid-cols-2">
		<div>
			<p class="yk-field__label">CA certificate</p>
			<PemInput
				bind:value={caCertPem}
				bind:collapsed={caFolded}
				summary={ca ? caName(ca) : ''}
				derLabel="CERTIFICATE"
				accept=".pem,.crt,.cer,.der"
			/>
		</div>
		<div>
			<p class="yk-field__label">CA private key (unencrypted PKCS#8)</p>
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

	<!-- Both secondary: the one primary button of this screen is the signature,
	     at the end of step 2. -->
	<div class="mt-5 flex flex-wrap items-center gap-2">
		<button
			type="button"
			onclick={loadCa}
			disabled={caLoading || !caCertPem.trim() || !caKeyPem.trim()}
			class="yk-btn"
		>
			<span class="yk-btn__icon"><Icon name={caLoading ? 'clock' : 'shield'} size={16} /></span>
			{caLoading ? 'Loading…' : 'Load the CA'}
		</button>

		<!-- The dry run this tool was missing: no CA of your own to paste, and the
		     page hands you a throwaway one so the rest can be tried at once. -->
		<button
			type="button"
			onclick={generateTestCa}
			disabled={generatingCa || caLoading}
			class="yk-btn"
		>
			<span class="yk-btn__icon"><Icon name={generatingCa ? 'clock' : 'stamp'} size={16} /></span>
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
<section class="yk-card mt-6 block">
	<h2 class="yk-card__title mb-4">2. Subject</h2>

	<!-- The charter's tabs: the open one in 600 over a 2px blue line, the ghost
	     reserving its bold width so nothing shifts. They keep the tablist roles
	     this switch has always announced. -->
	<div class="yk-tabs__list mb-5" role="tablist" aria-label="Subject key source">
		{#each [{ id: 'generate', label: 'New key pair' }, { id: 'csr', label: 'Sign a CSR' }] as m (m.id)}
			<button
				type="button"
				role="tab"
				aria-selected={mode === m.id}
				onclick={() => (mode = m.id as typeof mode)}
				class="yk-tabs__tab"
			>
				<span>{m.label}</span>
				<span class="yk-tabs__ghost" aria-hidden="true">{m.label}</span>
			</button>
		{/each}
	</div>

	{#if mode === 'csr'}
		<div class="mb-5">
			<p class="yk-field__label">
				PKCS#10 request: its subject and DNS SANs pre-fill the form below; the form wins.
			</p>
			<PemInput
				bind:value={csrPem}
				bind:collapsed={csrFolded}
				summary={csrName ? `${csrName} · signing request` : ''}
				derLabel="CERTIFICATE REQUEST"
				accept=".pem,.csr,.req,.der"
				decodeLabel="Read the CSR"
				secondaryDecode
				ondecode={readCsr}
			/>
			{#if csrError}
				<div class="mt-3"><Alert variant="error" title="CSR error">{csrError}</Alert></div>
			{/if}
		</div>
	{/if}

	<div class="grid gap-5 sm:grid-cols-2">
		<label class="yk-field">
			<span class="yk-field__label">Common Name (CN) *</span>
			<span class="yk-field__box">
				<input bind:value={commonName} required aria-required="true" class="yk-field__input" />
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
		{#if mode === 'generate'}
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
		{/if}
		<label class="yk-field">
			<span class="yk-field__label">Validity (days)</span>
			<span class="yk-field__box">
				<input type="number" bind:value={validityDays} min="1" max="7300" class="yk-field__input" />
			</span>
		</label>
		<label class="yk-field">
			<span class="yk-field__label">Subject Alternative Names (DNS)</span>
			<span class="yk-field__box">
				<input bind:value={sansText} class="yk-field__input" placeholder="service.internal" />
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
			<span>Intermediate CA, Basic Constraints cA = true</span>
		</label>
	</div>

	<div class="mt-6">
		<button
			type="button"
			onclick={sign}
			disabled={signing || !ca || !commonName.trim() || (mode === 'csr' && !csrPem.trim())}
			class="yk-btn yk-btn--primary"
		>
			<span class="yk-btn__icon"><Icon name={signing ? 'clock' : 'stamp'} size={16} /></span>
			{signing ? 'Signing…' : 'Sign the certificate'}
		</button>
	</div>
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
