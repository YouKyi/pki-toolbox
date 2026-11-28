# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

# ---- Stage 1: build the static site ----
# Digest-pinned for a reproducible, immutable build base. Renovate keeps the
# tag and the @sha256 digest in sync when a new node:26-alpine is published.
FROM node:26-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS builder
WORKDIR /app

# Install dependencies against the committed lockfile first (better layer caching).
COPY package.json pnpm-lock.yaml ./
# Install the exact pnpm version from package.json's `packageManager` field
# (hence after the COPY): a version hardcoded here drifts silently every time
# Renovate bumps that field, and the build would then run on a pnpm the
# lockfile was not written by. npm rather than corepack, which Node no longer
# bundles from v25 on. npm ignores the +sha512 suffix, so the tarball is
# fetched, checked against it (a missing suffix fails too), then installed.
RUN PM="$(node -p "require('./package.json').packageManager")" \
 && TGZ="$(npm pack --silent "${PM%%+*}")" \
 && node -e 'const [w,f]=process.argv.slice(1),h=require("crypto").createHash("sha512").update(require("fs").readFileSync(f)).digest("hex");if(h!==w)throw new Error(f+": sha512 "+h+" does not match packageManager")' "${PM#*+sha512.}" "$TGZ" \
 && npm install -g --no-fund --no-audit "./$TGZ" \
 && rm "$TGZ"
RUN pnpm install --frozen-lockfile

# Build the fully static output into /app/build.
COPY . .
RUN pnpm build

# ---- Stage 2: serve with nginx as a non-root user ----
# Version- and digest-pinned for an immutable runtime base. Renovate keeps the
# tag and the @sha256 digest in sync when a new nginx:1.31-alpine-slim ships.
FROM nginx:1.31-alpine-slim@sha256:c293b28729906d97fa5302fce3bd79bd27a3ea9a5d9604e21c6ff0ebf14549fc

# Alpine ships a security fix before the nginx image is rebuilt around it: the
# pinned base carries pcre2 10.48-r0, vulnerable to CVE-2026-103111. Upgrading
# the package by name keeps the rest of the base pinned to its digest. Drop this
# once an nginx:1.31-alpine-slim ships pcre2 10.49-r0 or later.
RUN apk upgrade --no-cache pcre2

# OCI image metadata. The defaults make a local `docker build` self-describing;
# CI overrides SOURCE_URL/VCS_REF/BUILD_DATE with the real repository, commit
# SHA and build timestamp via --build-arg.
ARG SOURCE_URL=https://github.com/youkyi/pki-toolbox
ARG VCS_REF=local
ARG BUILD_DATE=
LABEL org.opencontainers.image.title="pki-toolbox" \
	org.opencontainers.image.description="Self-hosted, 100% client-side PKI artefact decoder (X.509, CSR, chains, CRL, PKCS#7/#12, ASN.1) with self-signed certificate generation." \
	org.opencontainers.image.source="$SOURCE_URL" \
	org.opencontainers.image.url="$SOURCE_URL" \
	org.opencontainers.image.documentation="$SOURCE_URL#readme" \
	org.opencontainers.image.licenses="MIT" \
	org.opencontainers.image.revision="$VCS_REF" \
	org.opencontainers.image.created="$BUILD_DATE"

COPY --from=builder /app/build /usr/share/nginx/html
COPY nginx-main.conf /etc/nginx/nginx.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Run as an unprivileged user that can read, but not rewrite, what it serves:
# the web root and the nginx config keep the root ownership COPY gives them and
# are made world-readable (a+rX also covers a build context checked out with a
# restrictive umask), so a compromised worker cannot alter the pages, their CSP
# or the response headers. nginx writes only its pid and temp files, all under
# /tmp (nginx-main.conf); app owns /var/cache/nginx, home of the compiled-in
# temp paths that config overrides, only as a fallback. Validate the config at
# build time.
RUN adduser -D -u 1001 app \
	&& chown -R app:app /var/cache/nginx \
	&& chmod -R a+rX,go-w /usr/share/nginx/html /etc/nginx/conf.d /etc/nginx/nginx.conf \
	&& nginx -t \
	&& rm -rf /tmp/nginx.pid /tmp/nginx-client-body /tmp/nginx-proxy /tmp/nginx-fastcgi /tmp/nginx-uwsgi /tmp/nginx-scgi

USER app
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
	CMD wget -q -O- http://localhost:8080/ > /dev/null || exit 1
