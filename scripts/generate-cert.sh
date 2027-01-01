#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CERT_DIR="$ROOT_DIR/certs"
LAN_IP="${1:-}"

mkdir -p "$CERT_DIR"

SAN="DNS:localhost,IP:127.0.0.1"
if [[ -n "$LAN_IP" ]]; then
  SAN="$SAN,IP:$LAN_IP"
fi

openssl req \
  -x509 \
  -newkey rsa:2048 \
  -nodes \
  -sha256 \
  -days 365 \
  -keyout "$CERT_DIR/dev-key.pem" \
  -out "$CERT_DIR/dev-cert.pem" \
  -subj "/CN=art-generative.local" \
  -addext "subjectAltName=$SAN"

echo
echo "Certificate created in $CERT_DIR"
echo "Restart the server with: npm start"
if [[ -z "$LAN_IP" ]]; then
  echo "If you know the machine's LAN IP, you can regenerate it with:"
  echo "  npm run cert -- 192.168.1.50"
fi