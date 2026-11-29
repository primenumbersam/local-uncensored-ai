#!/usr/bin/env bash
set -euo pipefail

PORT="${PORT:-3000}"

echo "=== Local Uncensored AI: Tailscale HTTPS + PWA Setup ==="

if ! command -v tailscale >/dev/null 2>&1; then
  echo "Tailscale not found. Installing via official Tailscale install script..."
  curl -fsSL https://tailscale.com/install.sh | sh
fi

if ! tailscale status >/dev/null 2>&1; then
  echo "Bringing Tailscale online (follow the login URL if prompted)..."
  sudo tailscale up
fi

echo "Configuring Tailscale Serve (Tailnet-only HTTPS -> http://127.0.0.1:${PORT})..."
sudo tailscale serve --bg "http://127.0.0.1:${PORT}"

DNS_NAME="$(tailscale status --json | python3 -c 'import sys,json; d=json.load(sys.stdin); print((d.get("Self",{}).get("DNSName") or "").rstrip("."))' 2>/dev/null || true)"

echo ""
echo "Tailscale Serve is active!"
if [[ -n "${DNS_NAME}" ]]; then
  echo "Open this HTTPS URL from your mobile or PC browser (with Tailscale connected):"
  echo "  https://${DNS_NAME}"
  echo ""
  echo "To install as a PWA:"
  echo "  - iOS Safari: Share -> Add to Home Screen"
  echo "  - Android Chrome: Menu -> Install app"
  echo "  - Desktop Chrome/Edge: Address bar -> Install icon"
fi
echo ""
echo "Check serve status anytime with: tailscale serve status"
