import { test, expect } from '@playwright/test';
import { open, region, input } from './live';

/**
 * Artefacts that repeat a value, which real ones do: a SAN or an EKU listed
 * twice is legal DER and turns up in the wild. The chips used to be keyed by
 * their text, so a repeat threw during render and the page said "decoded"
 * above an empty region. Each repeat must render as its own chip.
 *
 * Both fixtures are public halves only (a self-signed P-256 certificate and a
 * CSR, generated once with openssl, key discarded), each carrying
 * `DNS:dup.pki-toolbox.test` twice and `serverAuth` twice.
 */

const DUP_CERT = `-----BEGIN CERTIFICATE-----
MIIBwjCCAWegAwIBAgIBATAKBggqhkjOPQQDAjAjMSEwHwYDVQQDDBhkdXAtc2Fu
LnBraS10b29sYm94LnRlc3QwIBcNMjYxMTI4MTkyMDA3WhgPMjEyNjExMDQxOTIw
MDdaMCMxITAfBgNVBAMMGGR1cC1zYW4ucGtpLXRvb2xib3gudGVzdDBZMBMGByqG
SM49AgEGCCqGSM49AwEHA0IABD0jN33918e6pSl/gQeYrOVW/ymdekAcFk5jF0HN
QsdtS02g+jzTcoZWYGfzIfW/ntDwAGptIosX3ExArDR9mjqjgYkwgYYwHQYDVR0O
BBYEFNFIPuzEUjmaSgL5MQ0wZ+HE02ZHMA8GA1UdEwEB/wQFMAMBAf8wNQYDVR0R
BC4wLIIUZHVwLnBraS10b29sYm94LnRlc3SCFGR1cC5wa2ktdG9vbGJveC50ZXN0
MB0GA1UdJQQWMBQGCCsGAQUFBwMBBggrBgEFBQcDATAKBggqhkjOPQQDAgNJADBG
AiEA7Toop4/PnCGX7MU0yhIOkNYd5slrvAP6kNpF14K65EsCIQCOU2m9E3hSo105
paVSNKz9UiSTfH1tHYA7xQDyaj5wjA==
-----END CERTIFICATE-----`;

const DUP_CSR = `-----BEGIN CERTIFICATE REQUEST-----
MIIBRDCB7AIBADAjMSEwHwYDVQQDDBhkdXAtc2FuLnBraS10b29sYm94LnRlc3Qw
WTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAAQ9Izd9/dfHuqUpf4EHmKzlVv8pnXpA
HBZOYxdBzULHbUtNoPo803KGVmBn8yH1v57Q8ABqbSKLF9xMQKw0fZo6oGcwZQYJ
KoZIhvcNAQkOMVgwVjA1BgNVHREELjAsghRkdXAucGtpLXRvb2xib3gudGVzdIIU
ZHVwLnBraS10b29sYm94LnRlc3QwHQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUF
BwMBMAoGCCqGSM49BAMCA0cAMEQCIFhmSUEhNElOjdEYboq9s/CYam7rb3hrqoMQ
CInZ1zU0AiAq2vD9cmAOy7KEIo3tjTIPrzu9ULhoa4XW+ctxwzC7NA==
-----END CERTIFICATE REQUEST-----`;

const SAN_CHIP = 'dns: dup.pki-toolbox.test';

// ---------------------------------------------------------------------------
// S27: a certificate repeating a SAN and an EKU renders every chip
// ---------------------------------------------------------------------------
test('S27 a certificate with a repeated SAN and EKU renders both chips', async ({ page }) => {
	await open(page, '/decode-certificate');
	await input(page).fill(DUP_CERT);
	await page.getByRole('button', { name: 'Decode' }).click();

	const result = region(page);
	await expect(
		result.getByRole('heading', { level: 2, name: /dup-san\.pki-toolbox\.test$/ })
	).toBeVisible();
	await expect(result.getByText(SAN_CHIP, { exact: true })).toHaveCount(2);
	await expect(result.getByText('serverAuth', { exact: true })).toHaveCount(2);
	await expect(result.getByText('The result could not be displayed')).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// S28: a CSR repeating a SAN and an EKU renders every chip
// ---------------------------------------------------------------------------
test('S28 a CSR with a repeated SAN and EKU renders both chips', async ({ page }) => {
	await open(page, '/decode-csr');
	await input(page).fill(DUP_CSR);
	await page.getByRole('button', { name: 'Decode' }).click();

	const result = region(page);
	await expect(result.getByText('CSR', { exact: true })).toBeVisible();
	await expect(result.getByText(SAN_CHIP, { exact: true })).toHaveCount(2);
	await expect(result.getByText('serverAuth', { exact: true })).toHaveCount(2);
	await expect(result.getByText('The result could not be displayed')).toHaveCount(0);
});
