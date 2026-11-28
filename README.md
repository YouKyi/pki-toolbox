# pki-toolbox

[![license: MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

A **self-hosted, 100 % client-side toolbox for PKI artefacts**: X.509
certificates, PKCS#10 CSRs, chains, CRLs, PKCS#7 and PKCS#12 bundles, raw
ASN.1, format conversion, fingerprints and certificate issuance. A
privacy-respecting, self-hostable replacement for online certificate decoders.

**Live demo:** <https://pki-toolbox.youkyi.net> (the demo is the same static
build you can self-host below; nothing you paste leaves your browser).

Every byte is parsed **inside your browser** with [`@peculiar/x509`](https://github.com/PeculiarVentures/x509)
and [`pkijs`](https://github.com/PeculiarVentures/PKI.js). Nothing is ever
uploaded, the backend only ships static files. You do not have to take that on
trust: see [Checkable privacy](#checkable-privacy) below.

## Tools

| Tool                    | Category   | Description                                                                                                        |
| ----------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------ |
| Certificate decoder     | Decoding   | Every field of an X.509 certificate: subject, issuer, validity, SANs, key usage, fingerprints                      |
| CSR decoder             | Decoding   | Subject, public key, signature algorithm and requested extensions of a PKCS#10 request                             |
| Chain decoder           | Decoding   | Orders a PEM bundle, checks each link: signature, CA flag, key usage, names, path length, dates (no trust store)   |
| CRL decoder             | Decoding   | Revoked entries, dates and revocation reasons                                                                      |
| PKCS#7 decoder          | Decoding   | Every certificate carried by a PKCS#7 / CMS bundle                                                                 |
| PKCS#12 decoder         | Decoding   | Opens password-protected `.p12` / `.pfx` files                                                                     |
| Fingerprints            | Inspection | SHA-1 / SHA-256 / SHA-512 of the DER                                                                               |
| ASN.1 viewer            | Inspection | Expandable tag/length/value tree of any DER artefact                                                               |
| Format conversion       | Conversion | PEM ↔ DER ↔ PKCS#7                                                                                                 |
| Self-signed certificate | Generation | Self-signed certificate and key pair (RSA / EC / Ed25519) via WebCrypto                                            |
| Sign from a CA          | Generation | Issues a certificate from an existing CA: new key pair or CSR, leaf or intermediate, with a ready-to-use fullchain |

The catalogue lives in a single registry (`src/lib/tools.ts`) that drives the
navbar and the home grid.

Around the tools themselves:

- **Paste anything on the home page.** The artefact is recognised by its bytes
  (PEM label or DER header, see `src/lib/pki/detect.ts`) and opens in the tool
  that reads it.
- **An artefact in the wrong tool says so** and offers the right one, carrying
  its content over. The handover happens in memory, never through the URL, so
  it stays out of history files, proxy logs and bookmark syncs.
- **"Same artefact in"** under a result carries it to the other tools that read
  it, so one paste answers several questions.
- A **verdict band** answers the question the tool exists for before any detail
  row, and the values that end up quoted in a ticket are one click to copy.
- Every tool takes a pasted artefact or an uploaded file, and ships a sample
  input so you can try it without one. `/` puts the caret in the input.

## Checkable privacy

The claim "it never leaves your browser" is verifiable from inside the page:

- Each input box carries a **Verify** panel that reads back the page's own
  `connect-src` directive from the policy it was served with, counts the
  requests able to carry data out since you pasted, and runs a live attempt the
  browser refuses in front of you, quoting the directive that blocked it.
- A pasted **private key is named and veiled**: the box says what it holds and
  that it has not left the page, with **Clear it** and **Show it anyway**.
  Nothing is decoded, transmitted or stored.
- Open your browser's network tab while decoding a certificate: you will not
  see a single request.

## Run it

Always run a pinned, immutable release tag (`vX.Y.Z`), never `latest`: a moving
tag cannot be audited or rolled back. Pick the current version from the
[image tags](https://github.com/youkyi/pki-toolbox/pkgs/container/pki-toolbox)
and, for the strongest guarantee, pin its digest as well
(`...:vX.Y.Z@sha256:...`). Replace `vX.Y.Z` below with that release.

```sh
docker run --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges -p 127.0.0.1:8080:8080 \
  ghcr.io/youkyi/pki-toolbox:vX.Y.Z
```

Then open <http://localhost:8080>.

### TLS is yours to provide

The container serves **plain HTTP** on port 8080. Run it behind a reverse proxy
that terminates TLS (Traefik, Caddy, nginx, ...): the tools that generate or
handle private keys rely on Web Crypto, which browsers expose only in a
**secure context**, that is over HTTPS or on `localhost`. When the proxy runs
on the same host, publish the port on loopback only (`127.0.0.1:8080:8080`, as
above and in the shipped `docker-compose.yml`) so the plain HTTP port is never
reachable from the network.

### Public images

Each release is published, under the same immutable `vX.Y.Z` tag, to:

| Registry                  | Image                        |
| ------------------------- | ---------------------------- |
| GitHub Container Registry | `ghcr.io/youkyi/pki-toolbox` |
| Docker Hub                | `youkyi/pki-toolbox`         |

```sh
docker pull ghcr.io/youkyi/pki-toolbox:vX.Y.Z   # or
docker pull youkyi/pki-toolbox:vX.Y.Z
```

### Self-host with Docker Compose

Use the repository's hardened
[`docker-compose.yml`](./docker-compose.yml) (read-only root filesystem with
the `/tmp` tmpfs nginx needs, dropped capabilities, `no-new-privileges`,
memory and CPU limits, loopback-only port). It has no default version: set the
release tag first, for example in an `.env` file next to it.

```sh
echo 'PKI_TOOLBOX_TAG=vX.Y.Z' > .env   # or vX.Y.Z@sha256:...
docker compose up -d
```

Without `PKI_TOOLBOX_TAG`, `docker compose` stops with an error instead of
running a stale release. Set `CI_REGISTRY_IMAGE=docker.io/youkyi/pki-toolbox`
to pull from Docker Hub instead of GHCR.

The image is built from `nginx:alpine-slim`, weighs about 25 MB, listens on the
non-privileged port **8080** and runs as a **non-root** user.

## Local development

Requires **Node 24** (the version the image and CI build with) and **pnpm 12**.
The exact pnpm version is pinned by the `packageManager` field of
`package.json`: `npm install -g "$(node -p "require('./package.json').packageManager")"`
installs it (corepack also works up to Node 24, Node 25 no longer ships it).

```sh
pnpm install
pnpm dev          # dev server on http://localhost:5173
pnpm test         # unit tests, single run (Vitest)
pnpm test:unit    # the same tests, in watch mode
pnpm test:e2e     # end-to-end tests (Playwright)
pnpm test:e2e:ui  # the same, in the Playwright UI
pnpm check        # svelte-check / TypeScript
pnpm lint         # Prettier + ESLint
pnpm format       # rewrite files with Prettier
pnpm build        # static build into ./build
pnpm preview      # serve ./build locally
```

### Building the Docker image

```sh
docker build -t pki-toolbox .
docker run -p 8080:8080 pki-toolbox
```

## How it works

- **SvelteKit 2** + **TypeScript**, built with `adapter-static` to plain
  HTML/JS: every route is prerendered and there is no Node runtime in
  production.
- **TailwindCSS** for layout, on the youkyi design system (identity 4), whose
  tokens and component styles are copied from `youkyi-brand` by
  `scripts/sync-brand.mjs`. Light, dark or following the system, the choice is
  persisted. See `DESIGN.md`.
- All parsing lives in pure, testable functions under `src/lib/pki/`, with no
  Svelte import: `parse.ts`, `chain.ts`, `crl.ts`, `pkcs7.ts`, `pkcs12.ts`,
  `asn1.ts`, `convert.ts`, `format.ts`, `pem.ts`, `oids.ts`, `detect.ts`,
  `generate.ts` and `sign.ts`. Each route under `src/routes/` is a thin UI
  shell around them.
- `@peculiar/x509` v2 builds its objects through tsyringe, which needs a
  Reflect metadata polyfill on the consumer side, so `@abraham/reflection` is
  imported ahead of it in every module that uses the library.
- PKCS#7 and PKCS#12 go through `pkijs`, whose Web Crypto engine is registered
  once in `src/lib/pki/engine.ts`.
- Unit tests live in `tests/pki/` (Vitest) and browser tests in `e2e/`
  (Playwright). Fixtures are real public roots (ISRG Root X1/X2) plus a
  generated EC chain and CSR, see `scripts/generate-fixtures.mjs`.

## Security posture

- **No network egress from the app.** The Content-Security-Policy is emitted by
  SvelteKit as a `<meta>` tag with `connect-src 'none'`; nginx adds
  `frame-ancestors 'none'`, `X-Frame-Options`, `X-Content-Type-Options`,
  `Referrer-Policy: no-referrer`, a restrictive `Permissions-Policy` and the
  cross-origin isolation headers. The Vercel demo sends the same header set
  (see `vercel.json`).
- **Hostile-input limits.** Every decoder rejects an input over 4 MB, and the
  ASN.1 walker is bounded in node count and nesting depth, so a malformed
  artefact cannot hang the tab.
- **Hardened runtime.** nginx runs as a non-root user on port 8080; the shipped
  `docker-compose.yml` adds a read-only root filesystem, `cap_drop: ALL`,
  `no-new-privileges` and resource limits.
- **Supply chain.** Both base images are pinned to immutable digests kept
  current by Renovate. CI fails on a fixable HIGH/CRITICAL finding, both on the
  repository (`trivy fs`) and on the freshly built image, which is also
  rejected when its base OS is end-of-life. The image is pushed as an untagged
  candidate, scanned by digest, and only that scanned digest is promoted, so a
  vulnerable image never receives a version tag. Licences are scanned in a
  separate, non-blocking pass.
- **Accessibility.** The interface meets WCAG 2.2 AA.

## Versioning & releases

This project follows [Semantic Versioning](https://semver.org/) and
[Conventional Commits](https://www.conventionalcommits.org/). Notable changes
are recorded in [`CHANGELOG.md`](./CHANGELOG.md). Contribution rules live in
[`CONTRIBUTING.md`](./CONTRIBUTING.md).

### Cutting a release

Releases go through the ci-catalog `auto-release` component (v5). A release
merge request is always ready; merging it is the only human step:

1. Every merge request and `main` pipeline runs `catalog:release-preview`: the
   next version, computed from the Conventional Commits since the last tag,
   and the `CHANGELOG.md` section it would publish (job log and artifact).
2. Every `main` pipeline also runs `catalog:release-prepare`. It keeps the
   `release/next` branch and its `chore(release): X.Y.Z` merge request
   (`CHANGELOG.md` and `package.json`) in step with `main`. The merge request
   keeps its number when the version changes and is never set to auto-merge.
3. Review it and merge it. The next `main` pipeline runs `catalog:release-tag`:
   after lint, tests and scans, it tags the head of the release merge request
   `vX.Y.Z`, signed with the CI release key (SSH). The tag pipeline verifies
   the signature first, then promotes the image and publishes the GitLab
   Release, with no further step.

Never push to `release/next`: CI rewrites it. Better notes go under
`## [Unreleased]` on `main`, through a regular merge request, and the release
merge request follows. Prefix its title with `Draft:` to hold a release. To
force a version, write its `## [X.Y.Z]` section by hand in a regular merge
request. The project merges with merge commits, requires a green pipeline and
refuses skipped pipelines: the preparation and the tag check these settings.

What lands in the section: whatever is written under `## [Unreleased]` is
published as is; when it is empty, CI writes it from the `feat`, `fix` and
`perf` commits. Dependency updates are always added, one line per dependency
at its latest version.

Verify a release tag with the public key committed in this repository:

```sh
git -c gpg.ssh.allowedSignersFile=allowed_signers verify-tag v1.2.3
```

The manual path still works: a tag signed by hand on the head of the release
merge request, pushed after the merge and before `catalog:release-tag` runs,
makes that job a no-op. Its signature is checked like the
bot's, each maintainer with their own tools: OpenPGP (YubiKey) against the keys
in `release-signers.asc`, SSH against `allowed_signers`, next to the CI key. A
tag signed by any other key is refused. Keys are added by merge request; a key
that is still valid is never removed.

### The pipeline

Lint, unit tests and end-to-end tests run on every push. The scan, build and
release stages come from the shared `youkyi-hq/platform/ci/ci-catalog`
components (`gitleaks-scan`, `ggshield-scan`, `trivy-vuln`, `trivy-secret`,
`trivy-license`, `container-image`, `auto-release`, `gitlab-release`), pinned in
[`.gitlab-ci.yml`](./.gitlab-ci.yml).

A `vX.Y.Z` tag runs the whole chain: repository scans, image build pushed as a
`candidate-*` tag, image scan by digest, promotion of that digest to `vX.Y.Z`
in the GitLab registry and to the public mirrors (ghcr.io, Docker Hub), then a **GitLab Release whose notes are the matching `## [X.Y.Z]` section
extracted from `CHANGELOG.md`** (an empty section fails the job rather than
publishing empty notes).

A push to `main` runs the same pipeline minus the release step, and the image
job runs only when a file affecting the build changed, so a docs- or
config-only push does not rebuild the image.

Dependencies are kept up to date by [Renovate](https://docs.renovatebot.com/),
which extends the shared `youkyi-hq/platform/ci/renovate-config` preset
(see [`renovate.json`](./renovate.json)).

## License

[MIT](./LICENSE)
