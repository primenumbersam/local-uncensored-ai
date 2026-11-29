#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js is required (v20+)." >&2
  exit 1
fi

if [[ ! -f "${ROOT_DIR}/web/dist/index.html" ]]; then
  echo "web/dist/ not found — building PWA frontend..."
  if [[ ! -d "${ROOT_DIR}/web/node_modules" ]]; then
    (cd "${ROOT_DIR}/web" && npm install)
  fi
  (cd "${ROOT_DIR}/web" && npm run build)
fi

export PORT="${PORT:-3000}"
export HOST="${HOST:-0.0.0.0}"

echo "Starting Local Uncensored AI gateway on http://${HOST}:${PORT} ..."
exec node "${ROOT_DIR}/server/index.js"
