#!/usr/bin/env bash
# Smoke-test a built image using the real compose.yaml.
#
#   ./scripts/smoke-test.sh [image]        (default: personal-cms:local)
#
# Starts PostgreSQL + the CMS with throwaway secrets in a temp directory and
# checks health, migrations, authentication boundaries and container hardening
# over real HTTP. Cleans up after itself. Needs only Docker and curl.
set -euo pipefail

IMAGE="${1:-personal-cms:local}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKDIR="$(mktemp -d)"
PROJECT="cms-smoke-$$"
PORT="${SMOKE_PORT:-13070}"
BASE="http://127.0.0.1:${PORT}"
FAILURES=0

rand() { openssl rand -hex 24; }
API_KEY="$(rand)"

cleanup() {
  local code=$?
  if [ "$FAILURES" -gt 0 ] || [ "$code" -ne 0 ]; then
    echo "---- cms logs (tail) ----"
    docker compose -p "$PROJECT" --project-directory "$WORKDIR" -f "$WORKDIR/compose.yaml" logs --tail 80 cms || true
  fi
  docker compose -p "$PROJECT" --project-directory "$WORKDIR" -f "$WORKDIR/compose.yaml" down -v --remove-orphans >/dev/null 2>&1 || true
  # Postgres files are owned by the container's postgres user; remove via a container.
  docker run --rm -v "$WORKDIR:/w" alpine:3 rm -rf /w/data >/dev/null 2>&1 || true
  rm -rf "$WORKDIR"
}
trap cleanup EXIT

cp "$REPO_ROOT/compose.yaml" "$WORKDIR/compose.yaml"
mkdir -p "$WORKDIR/data/media" "$WORKDIR/data/postgres"

cat >"$WORKDIR/.env" <<EOF
PUBLIC_SERVER_URL=https://cms.smoke.test
PAYLOAD_SECRET=$(rand)
POSTGRES_USER=cms
POSTGRES_PASSWORD=$(rand)
POSTGRES_DB=cms
CLERK_PUBLISHABLE_KEY=pk_live_$(printf 'clerk.smoke.test$' | base64 | tr -d '=\n')
CLERK_SECRET_KEY=sk_live_smoke_test_placeholder
CLERK_ALLOWED_USER_IDS=user_smoketest
CMS_API_SECRETS=${API_KEY}
CMS_IMAGE=${IMAGE}
CMS_PORT=${PORT}
CMS_UID=$(id -u)
CMS_GID=$(id -g)
LOG_LEVEL=info
EOF

compose() { docker compose -p "$PROJECT" --project-directory "$WORKDIR" -f "$WORKDIR/compose.yaml" "$@"; }

echo "==> Starting stack with ${IMAGE}"
compose up -d --quiet-pull

echo "==> Waiting for /api/health"
for i in $(seq 1 90); do
  if curl -fsS "$BASE/api/health" >/dev/null 2>&1; then break; fi
  if [ "$i" -eq 90 ]; then echo "CMS did not become healthy"; exit 1; fi
  sleep 2
done

check() { # name expected actual
  if [ "$2" = "$3" ]; then
    printf '  \033[32mPASS\033[0m %s\n' "$1"
  else
    printf '  \033[31mFAIL\033[0m %s (expected %s, got %s)\n' "$1" "$2" "$3"
    FAILURES=$((FAILURES + 1))
  fi
}
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
header() { curl -s -o /dev/null -D - "${@:2}" | tr -d '\r' | awk -v h="$1" 'tolower($1)==tolower(h)":" {sub(/^[^:]+: /,""); print; exit}'; }

echo "==> Health & database"
check "GET /api/health → 200" 200 "$(status "$BASE/api/health")"
check "health reports database ok" '"database":"ok"' "$(curl -s "$BASE/api/health" | grep -o '"database":"ok"')"
check "migrations applied (posts table exists)" 1 \
  "$(compose exec -T db psql -U cms -d cms -tAc "select count(*) from information_schema.tables where table_name='posts'")"

echo "==> Content API authentication"
check "GET /api/v1/posts without key → 401" 401 "$(status "$BASE/api/v1/posts")"
check "GET /api/v1/posts wrong key → 401" 401 "$(status -H 'Authorization: Bearer wrong-key-wrong-key-wrong-key-00' "$BASE/api/v1/posts")"
check "GET /api/v1/posts valid key → 200" 200 "$(status -H "Authorization: Bearer ${API_KEY}" "$BASE/api/v1/posts")"
check "response envelope" '"success":true' "$(curl -s -H "Authorization: Bearer ${API_KEY}" "$BASE/api/v1/posts" | grep -o '"success":true')"
check "POST /api/v1/posts valid key → 405" 405 "$(status -X POST -H "Authorization: Bearer ${API_KEY}" "$BASE/api/v1/posts")"
check "DELETE /api/v1/posts/x valid key → 405" 405 "$(status -X DELETE -H "Authorization: Bearer ${API_KEY}" "$BASE/api/v1/posts/x")"
check "unknown /api/v1 path valid key → 404" 404 "$(status -H "Authorization: Bearer ${API_KEY}" "$BASE/api/v1/nope")"
check "?status=draft rejected → 400" 400 "$(status -H "Authorization: Bearer ${API_KEY}" "$BASE/api/v1/posts?status=draft")"

echo "==> Payload REST API is closed to anonymous visitors"
check "GET /api/posts → 403" 403 "$(status "$BASE/api/posts")"
check "GET /api/posts?draft=true → 403" 403 "$(status "$BASE/api/posts?draft=true")"
check "POST /api/posts → 403" 403 "$(status -X POST -H 'Content-Type: application/json' -H "Origin: https://cms.smoke.test" -d '{"title":"x"}' "$BASE/api/posts")"
check "GET /api/users → 403" 403 "$(status "$BASE/api/users")"
check "GET /api/media → 403" 403 "$(status "$BASE/api/media")"
check "Content API key does not unlock Payload REST" 403 "$(status -H "Authorization: Bearer ${API_KEY}" "$BASE/api/posts")"
check "POST /api/users/login not available" 1 "$([ "$(status -X POST -H 'Content-Type: application/json' -d '{"email":"a@b.c","password":"x"}' "$BASE/api/users/login")" != 200 ] && echo 1 || echo 0)"
check "GraphQL disabled" 1 "$([ "$(status -X POST -H 'Content-Type: application/json' -d '{"query":"{__typename}"}' "$BASE/api/graphql")" != 200 ] && echo 1 || echo 0)"

echo "==> Admin dashboard requires sign-in"
ADMIN_STATUS="$(status "$BASE/admin")"
check "GET /admin redirects (307)" 307 "$ADMIN_STATUS"
check "GET /admin → /sign-in" 1 "$(header location "$BASE/admin" | grep -c '/sign-in' || true)"
check "GET /admin/collections/posts → /sign-in" 1 "$(header location "$BASE/admin/collections/posts" | grep -c '/sign-in' || true)"
check "forged __session cookie still redirected" 307 "$(status -H 'Cookie: __session=eyJhbGciOiJub25lIn0.eyJzdWIiOiJ1c2VyX3Ntb2tldGVzdCJ9.; __client_uat=9999999999' "$BASE/admin")"
check "GET /sign-in → 200" 200 "$(status "$BASE/sign-in")"

echo "==> Security headers"
check "X-Content-Type-Options" nosniff "$(header x-content-type-options "$BASE/sign-in")"
check "X-Frame-Options" SAMEORIGIN "$(header x-frame-options "$BASE/sign-in")"
check "no X-Powered-By" "" "$(header x-powered-by "$BASE/sign-in")"

echo "==> Container hardening"
check "cms runs as non-root" "$(id -u)" "$(compose exec -T cms id -u)"
check "cms root filesystem is read-only" 1 "$(compose exec -T cms sh -c 'touch /app/x 2>/dev/null && echo 0 || echo 1')"
check "media volume is writable" 1 "$(compose exec -T cms sh -c 'touch /app/media/.w && rm /app/media/.w && echo 1 || echo 0')"
check "postgres has no published port" "" "$(docker port "$(compose ps -q db)" 2>/dev/null || true)"
check "cms published on loopback only" 1 "$(docker port "$(compose ps -q cms)" | grep -c "^3000/tcp -> 127.0.0.1:${PORT}$" || true)"

echo "==> Graceful shutdown"
start=$(date +%s)
compose stop -t 20 cms >/dev/null 2>&1
elapsed=$(( $(date +%s) - start ))
check "cms stops promptly on SIGTERM (<15s)" 1 "$([ "$elapsed" -lt 15 ] && echo 1 || echo 0)"

if [ "$FAILURES" -gt 0 ]; then
  echo "Smoke test FAILED: ${FAILURES} check(s)"
  exit 1
fi
echo "Smoke test passed"
