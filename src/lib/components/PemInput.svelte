<script lang="ts">
	/**
	 * Shared input control for every decode tool: a PEM textarea that also
	 * accepts drag-and-dropped or browsed files. Binary DER files are wrapped
	 * into a PEM block (`derLabel`) so the textarea always shows armoured text.
	 */
	import { tick } from 'svelte';
	import Icon from './Icon.svelte';
	import Alert from './Alert.svelte';
	import NoNetworkProof from './NoNetworkProof.svelte';
	import RouteSuggestion from './RouteSuggestion.svelte';
	import { network } from '#lib/network.svelte.js';
	import { bytesToBase64, derToPem, MAX_INPUT_BYTES } from '#lib/pki/pem.js';
	import { detectBytes, detectPrivateKey, type Detected } from '#lib/pki/detect.js';

	type Props = {
		value: string;
		placeholder?: string;
		/** PEM label used when wrapping an uploaded binary DER file. */
		derLabel?: string;
		accept?: string;
		loading?: boolean;
		decodeLabel?: string;
		/** Optional sample to load via the "Example" button. */
		example?: string;
		/**
		 * Folds the editor into a one-line recap. A decoded artefact is worth more
		 * screen than the base64 the user just pasted, so the caller sets this on a
		 * successful decode and the answer takes the viewport back.
		 *
		 * This used to default to `false`, which meant a page that said nothing kept
		 * the old full-height editor, and that is exactly how the conversion page
		 * drifted for a week without anyone noticing. The default is the shared
		 * behaviour; a page that wants the editor to stay open has to say so.
		 */
		collapsed?: boolean;
		/** Opts a page out of folding entirely, for an input with no result of its own. */
		neverFolds?: boolean;
		/** What the recap names, e.g. the decoded subject. Falls back to a count. */
		summary?: string;
		/** True while the page holds a decoding error for this input. */
		invalid?: boolean;
		/** Id of the element explaining that error, tied to the field. */
		errorId?: string;
		/**
		 * Declares that this field is meant to hold a private key, as the signing
		 * page's CA key is. It changes what the veil says, never whether it
		 * appears: key material stays covered even where the key is wanted.
		 */
		acceptsPrivateKey?: boolean;
		/** Prevents a generic tool from acting on private-key material. */
		rejectsPrivateKey?: boolean;
		/**
		 * Half-height field, for a box that is a doorway rather than a workbench:
		 * the home page only has to recognise what was pasted, not give the reader
		 * room to read it.
		 */
		compact?: boolean;
		/**
		 * Holds the action back when the caller knows there is nothing to do with
		 * what is in the box. The reason belongs to whatever already says it: the
		 * key veil, for instance, states its case before the button is reached.
		 */
		decodeDisabled?: boolean;
		/**
		 * Draws the decode button as a secondary one, for a page whose main action
		 * is elsewhere (the signing page reads a CSR, then signs): the charter
		 * allows one primary button per screen.
		 */
		secondaryDecode?: boolean;
		ondecode?: () => void;
	};

	let {
		value = $bindable(''),
		placeholder = 'Paste a PEM block here (-----BEGIN …-----)…',
		derLabel = 'CERTIFICATE',
		accept = '.pem,.crt,.cer,.der,.txt,.csr,.req,.p7b',
		loading = false,
		decodeLabel = 'Decode',
		example,
		collapsed = $bindable(false),
		neverFolds = false,
		summary,
		invalid = false,
		errorId,
		acceptsPrivateKey = false,
		rejectsPrivateKey = false,
		compact = false,
		decodeDisabled = false,
		secondaryDecode = false,
		ondecode
	}: Props = $props();

	let dragOver = $state(false);
	let fileError = $state('');
	/** A dropped file that belongs to another tool, with what to hand it. */
	let mismatch = $state<{ detected: Detected; artefact: string } | null>(null);
	let fileInput: HTMLInputElement | undefined = $state();
	let textarea: HTMLTextAreaElement | undefined = $state();

	/** Local id so the file error can be tied to the field it describes. */
	const fileErrorId = $props.id();

	const blockCount = $derived((value.match(/-----BEGIN /g) ?? []).length);
	const byteSize = $derived(new TextEncoder().encode(value).length);
	const sizeLabel = $derived(
		byteSize < 1024 ? `${byteSize} B` : `${(byteSize / 1024).toFixed(1)} kB`
	);
	const recap = $derived(
		summary || (blockCount === 1 ? '1 PEM block' : `${blockCount} PEM blocks`)
	);

	/**
	 * The count the proof panel reports runs from the moment an artefact was
	 * handed over, because that is the question a reader actually has: not
	 * whether the page has ever loaded a font, but whether what they just
	 * pasted went anywhere.
	 */
	let hadContent = false;
	$effect(() => {
		const has = value.trim().length > 0;
		if (has && !hadContent) network.mark();
		hadContent = has;
	});

	/**
	 * A private key, wherever it lands and whatever it travels with. On a tool
	 * that never needed one the parsing layer would have failed on it
	 * generically, after the reader had already pressed the button; on the
	 * signing page it is exactly what the step asks for. Either way it is named
	 * the moment it arrives, and either way its content stays covered, including
	 * inside a bundle whose certificate is what the paste is really about.
	 */
	const pastedKey = $derived(detectPrivateKey(value));

	/** "a private key" opens the sentence, so it carries the capital. */
	const keyName = (detected: Detected) =>
		`${detected.label[0].toUpperCase()}${detected.label.slice(1)}`;

	/** Set once the reader asks to see the key. */
	let revealed = $state(false);

	/** The field is away while the veil is up, so it is focused once it returns. */
	async function reveal() {
		revealed = true;
		await tick();
		textarea?.focus();
	}
	const veiled = $derived(Boolean(pastedKey) && !revealed);
	/**
	 * A key is only a warning where no key was asked for. On the signing page the
	 * CA key is the whole point, so the box stays neutral and the veil is a
	 * discretion, not an alarm.
	 */
	const unwantedKey = $derived(Boolean(pastedKey) && !acceptsPrivateKey);
	const actionDisabled = $derived(decodeDisabled || (rejectsPrivateKey && unwantedKey));
	/**
	 * The field's error look follows what the field already tells assistive
	 * technology (`aria-invalid`): red is for a real error. An unwanted private
	 * key is a warning, not an error (nothing left the page), so it takes the
	 * orange of the warning role instead.
	 */
	const fieldError = $derived(invalid || Boolean(fileError));
	const fieldWarning = $derived(unwantedKey && !fieldError);

	// Emptying the box, or replacing the key with something else, restores the
	// veil for whatever lands next.
	$effect(() => {
		if (!pastedKey) revealed = false;
	});

	/**
	 * Reopening the editor puts the caret back where the reader left off. The
	 * focus waits for `tick()`: at microtask time the textarea does not exist
	 * yet, since Svelte has not applied the update that renders it.
	 */
	async function edit() {
		collapsed = false;
		await tick();
		textarea?.focus();
	}

	function clear() {
		value = '';
		fileError = '';
		mismatch = null;
		collapsed = false;
	}

	async function readFile(file: File) {
		fileError = '';
		mismatch = null;
		if (file.size > MAX_INPUT_BYTES) {
			fileError = `File too large (limit: ${MAX_INPUT_BYTES / (1024 * 1024)} MB).`;
			return;
		}
		try {
			const bytes = new Uint8Array(await file.arrayBuffer());
			if (bytes.length === 0) {
				fileError = 'The file is empty.';
				return;
			}
			// A PEM marker anywhere means text: a byte-order mark, a blank first
			// line or the "Bag Attributes" header openssl writes all come before the
			// dashes, and wrapping that text as DER hid the key it held from the veil.
			const text = new TextDecoder().decode(bytes);
			if (/-----BEGIN /i.test(text)) {
				value = text;
				return;
			}
			// A keystore armoured as a certificate is a lie the ASN.1 parser then
			// reports as the reader's mistake. When the bytes say what they are and
			// this tool does not read it, say so instead of wrapping it.
			const detected = detectBytes(bytes);
			if (detected?.kind === 'pkcs12' && derLabel !== 'PKCS12') {
				mismatch = { detected, artefact: bytesToBase64(bytes) };
				return;
			}
			// A raw key keeps a key's armour, so the veil and the refusals see it
			// for what it is rather than as the certificate this tool expected.
			if (detected?.kind === 'private-key' || detected?.kind === 'encrypted-private-key') {
				const keyLabel = detected.kind === 'private-key' ? 'PRIVATE KEY' : 'ENCRYPTED PRIVATE KEY';
				value = derToPem(bytes, derLabel.includes('PRIVATE KEY') ? derLabel : keyLabel);
				return;
			}
			value = derToPem(bytes, derLabel);
		} catch {
			fileError = 'Could not read this file.';
		}
	}

	function onDrop(event: DragEvent) {
		event.preventDefault();
		dragOver = false;
		const file = event.dataTransfer?.files?.[0];
		if (file) readFile(file);
	}

	function onFilePick(event: Event) {
		const file = (event.target as HTMLInputElement).files?.[0];
		if (file) readFile(file);
	}

	function onKeydown(event: KeyboardEvent) {
		if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
			event.preventDefault();
			if (!actionDisabled) ondecode?.();
		}
	}
</script>

<div class="space-y-3">
	<!-- Charter components: the box is a Textarea field (frame, focus ring, error
	     contour), the file error is that field's message, and a file dragged over
	     it takes the drag state of FileUpload. The box is not a FileUpload itself:
	     it is where an artefact is pasted, and a click must land in the text, not
	     open a file picker. -->
	<div
		class="yk-field {fieldError ? 'yk-field--error' : ''} {fieldWarning ? 'yk-field--warning' : ''}"
	>
		{#if collapsed && !neverFolds}
			<!-- The decoded artefact owns the viewport now; the source stays one click
			     away. Recap on the raised plane so it reads as a folded editor, not as
			     a result. -->
			<div
				class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--yk-radius-lg)] border border-line bg-surface-2 px-4 py-3"
			>
				<Icon name="file-text" size={16} class="shrink-0 text-ink-3" />
				<p class="min-w-[8rem] flex-1 truncate text-sm text-ink" title={recap}>
					{recap}<span class="text-ink-3">{` · ${sizeLabel}`}</span>
				</p>
				<div class="flex shrink-0 items-center gap-2">
					<button type="button" onclick={edit} data-yk-edit class="yk-btn yk-btn--sm">
						<Icon name="file-text" size={16} /> Edit input
					</button>
					<button type="button" onclick={clear} class="yk-btn yk-btn--sm">
						<Icon name="close" size={16} /> Clear
					</button>
				</div>
			</div>
		{:else}
			<!-- The frame keeps no padding of its own: the privacy line runs edge to
			     edge, and the field carries the charter's inner spacing. The height is
			     the tool's, not the charter's five-to-eight lines: a certificate is
			     twenty lines of base64 and the workbench has to show most of them. -->
			<div
				role="group"
				aria-label="PEM input area"
				class="yk-field__box yk-textarea pkt-pem-box flex-col gap-0 p-0"
				ondragover={(e) => {
					e.preventDefault();
					dragOver = true;
				}}
				ondragleave={() => (dragOver = false)}
				ondrop={onDrop}
			>
				<!-- The claim belongs to the box that receives the artefact, not to a
				     line under the action row where it was read after the fact. -->
				<NoNetworkProof />
				<!-- The veil REPLACES the field rather than covering it. Laid over it, its
				     four lines overflowed a short box: the home page's doorway is half the
				     height of a tool's workbench, and the buttons fell through the bottom
				     border. The value lives in state, not in the DOM, so nothing is lost
				     while the field is away. -->
				{#if pastedKey && veiled}
					<!-- The product's own rule, applied to the box: private key material is
					     never displayed. Covering it is the message, and it is the one
					     treatment nobody can miss.

					     Reading the key back is a legitimate need, so the veil lifts on
					     demand and stays lifted. It never lifts by itself: the caret is
					     already in the field when a paste lands, and lifting on focus would
					     mean the veil is never seen by the one person it is for. Both its
					     controls sit in the tab order, so nobody is trapped. -->
					<!-- The live region is the sentence, not the panel. On the panel, a
					     screen reader recited the whole subtree on insertion, the two button
					     labels included, so the controls were read as prose before they
					     could be reached. They stay visible, clickable and in the tab order;
					     they simply stop being announced as text. -->
					<div
						class="flex flex-col items-center justify-center gap-1 px-6 py-8 text-center {compact
							? 'min-h-32'
							: 'min-h-64'}"
					>
						<Icon name="lock" size={24} class={unwantedKey ? 'text-warning' : 'text-ink-3'} />
						<p role="status" class="mt-1 text-lg font-semibold text-ink">
							{keyName(pastedKey)} is in this box.
						</p>
						<p class="max-w-md text-sm text-ink-2">
							{acceptsPrivateKey
								? 'It is what this step needs. It is imported non-extractable, never leaves this page, and stays hidden here.'
								: 'It has not left this page, and nothing here needs it. Its content stays hidden.'}
						</p>
						<div class="mt-3 flex flex-wrap items-center justify-center gap-3">
							<button type="button" onclick={clear} class="yk-btn yk-btn--sm">
								<Icon name="close" size={16} /> Clear it
							</button>
							<!-- A text link, not a button shape: the charter has no class for
							     one, so it takes the page's link look (ink, action underline). -->
							<button
								type="button"
								onclick={reveal}
								class="rounded text-sm font-medium text-ink underline decoration-action decoration-2 underline-offset-[0.22em] transition-colors hover:text-action max-sm:min-h-11"
							>
								Show it anyway
							</button>
						</div>
					</div>
				{:else}
					<!-- `flex-none`: the charter's control grows as a flex item, and in a
					     column without a height of its own that would size it to its text,
					     overriding the fixed workbench height. -->
					<textarea
						bind:this={textarea}
						bind:value
						{placeholder}
						aria-label="PKI artefact input"
						required
						aria-required="true"
						spellcheck="false"
						aria-invalid={invalid || Boolean(fileError) || undefined}
						aria-describedby={[fileError ? fileErrorId : '', invalid ? errorId : '']
							.filter(Boolean)
							.join(' ') || undefined}
						autocomplete="off"
						onkeydown={onKeydown}
						class="yk-field__input yk-textarea__control max-h-none flex-none resize-y px-4 py-3 {compact
							? 'h-32'
							: 'h-64'} font-mono text-[length:var(--yk-text-code)] leading-[var(--yk-leading-code)]"
					></textarea>
				{/if}
				{#if dragOver}
					<!-- The surface under the zone keeps the field's text from showing
					     through the action tint, which is translucent in the dark theme. -->
					<div
						class="yk-upload yk-upload--dragover pointer-events-none absolute inset-0 rounded-[inherit] bg-surface-1"
					>
						<div class="yk-upload__zone h-full">
							<Icon name="upload" size={20} class="yk-upload__icon" />
							<span class="yk-upload__title">Drop the file</span>
						</div>
					</div>
				{/if}
			</div>
		{/if}

		{#if fileError}
			<!-- `role="alert"` because this message replaces nothing on screen and is
			     the only feedback a dropped file gets: without it, an oversized file is
			     silent for a screen reader. -->
			<p id={fileErrorId} role="alert" class="yk-field__msg">{fileError}</p>
		{/if}
	</div>

	{#if mismatch}
		<Alert variant="warn" title="This file belongs to another tool">
			<RouteSuggestion detected={mismatch.detected} artefact={mismatch.artefact} />
		</Alert>
	{/if}

	<!-- Folded, the recap carries its own two controls; a second action row would
	     offer to decode what is already decoded. -->
	<div class="flex flex-wrap items-center gap-2" class:hidden={collapsed && !neverFolds}>
		{#if ondecode}
			<button
				type="button"
				onclick={() => ondecode?.()}
				disabled={loading || actionDisabled || value.trim().length === 0}
				class="yk-btn {secondaryDecode ? '' : 'yk-btn--primary'}"
			>
				{#if loading}
					<Icon name="clock" size={16} /> Analyzing…
				{:else}
					<Icon name="shield" size={16} /> {decodeLabel}
				{/if}
			</button>
		{/if}

		<button type="button" onclick={() => fileInput?.click()} class="yk-btn">
			<Icon name="upload" size={16} /> Import a file
		</button>

		{#if example}
			<button type="button" onclick={() => (value = example)} class="yk-btn">
				<Icon name="file-text" size={16} /> Load an example
			</button>
		{/if}

		{#if value}
			<button type="button" onclick={clear} class="yk-btn">
				<Icon name="close" size={16} /> Clear
			</button>
		{/if}

		<input
			bind:this={fileInput}
			type="file"
			{accept}
			onchange={onFilePick}
			aria-label="Import a PKI file"
			class="hidden"
			tabindex="-1"
		/>
	</div>
	{#if ondecode}
		<!-- Kbd of the charter: a combination is one key per press, joined by "+",
		     and the ⌘ glyph is named for a screen reader. -->
		<p class="hidden text-xs text-ink-3 sm:block">
			Tip: <kbd class="yk-kbd">/</kbd> to jump here,
			<kbd class="yk-kbd yk-kbd--combo">
				<kbd class="yk-kbd">
					Ctrl/<span class="yk-kbd__symbol" aria-hidden="true">⌘</span><span class="sr-only">
						Command
					</span>
				</kbd><span class="yk-kbd__sep">+</span><kbd class="yk-kbd">Enter</kbd>
			</kbd> to decode.
		</p>
	{/if}
</div>
