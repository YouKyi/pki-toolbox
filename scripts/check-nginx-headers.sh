#!/bin/sh
# Checks the response headers served by the nginx image.
#
# Usage: scripts/check-nginx-headers.sh [base-url]   (default http://127.0.0.1:8080)
# Run it against a container of the built image, e.g.
#   docker run -d --rm -p 127.0.0.1:8080:8080 <image>
# Exits non-zero on the first response missing a security header, or with a
# wrong cache policy. Needs only sh, curl and grep.
set -eu

BASE=${1:-http://127.0.0.1:8080}
ASSET=$(curl -fsS "$BASE/" | grep -o '/_app/immutable/[^"]*\.js' | head -n 1)
[ -n "$ASSET" ] || { echo "FAIL: no /_app/immutable/*.js referenced by /" >&2; exit 1; }

fail() {
	echo "FAIL: $1" >&2
	exit 1
}

# check <path> <expected status> <expected Cache-Control, or "none">
check() {
	h=$(curl -sS -o /dev/null -D - --path-as-is "$BASE$1" | tr -d '\r')
	echo "$h" | head -n 1 | grep -q " $2" || fail "$1: expected $2, got $(echo "$h" | head -n 1)"
	for want in \
		'X-Content-Type-Options: nosniff' \
		'X-Frame-Options: DENY' \
		'Referrer-Policy: no-referrer' \
		"Content-Security-Policy: frame-ancestors 'none'" \
		'Permissions-Policy: camera=(), microphone=(), geolocation=(), usb=(), payment=()' \
		'Cross-Origin-Opener-Policy: same-origin' \
		'Cross-Origin-Resource-Policy: same-origin'; do
		echo "$h" | grep -qiF "$want" || fail "$1: missing '$want'"
	done
	echo "$h" | grep -qi '^Server: nginx/' && fail "$1: nginx version disclosed"
	if [ "$3" = none ]; then
		echo "$h" | grep -qi '^Cache-Control:' && fail "$1: unexpected Cache-Control"
	else
		echo "$h" | grep -qiF "Cache-Control: $3" || fail "$1: expected Cache-Control: $3"
	fi
	echo "ok   $1 ($2)"
}

check / 200 no-cache
check /unknown-route 200 no-cache
check "$ASSET" 200 'public, max-age=31536000, immutable'
check /_app/immutable/missing.js 404 none
check /_app/immutable/chunks 404 none
check /_app/immutable/ 404 none
# Directory without trailing slash: the redirect must stay relative.
check /_app 301 no-cache
curl -sSI "$BASE/_app" | grep -qi '^Location: /_app/' || fail "/_app: Location is not relative"
check '/%' 400 none
