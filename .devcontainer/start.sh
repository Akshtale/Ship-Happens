#!/usr/bin/env bash
# Starts the whole stack inside a GitHub Codespace: a private copy for whoever opened it.
# Codespaces serves each forwarded port at its own name, so the app and Flagsmith are told those names, and only those.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -n "${CODESPACE_NAME:-}" ]; then
  domain="${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
  export ALLOWED_HOSTS="${CODESPACE_NAME}-3000.${domain}"
  export DJANGO_ALLOWED_HOSTS="localhost,127.0.0.1,flagsmith,${CODESPACE_NAME}-8000.${domain}"
  export PUBLIC_FLAGSMITH_URL="https://${CODESPACE_NAME}-8000.${domain}"
fi

# docker-in-docker can need a moment after the codespace starts
for _ in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 2; done

docker compose up -d --build

echo "Waiting for Flagsmith to be set up (a few minutes on the first start)..."
for _ in $(seq 1 120); do
  if curl -fsS http://localhost:3000/api/health 2>/dev/null | grep -q '"ready":true'; then
    echo "Ship Happens is ready: open port 3000 from the Ports tab."
    exit 0
  fi
  sleep 5
done
echo "Still starting. Check: docker compose logs -f"
