#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET_DIR="${1:-$HOME/.gemini/config/plugins/feature-requests}"

mkdir -p "$(dirname "$TARGET_DIR")"
ln -sfn "$SCRIPT_DIR" "$TARGET_DIR"

echo "Installed feature-requests AGY plugin -> $TARGET_DIR"
echo "Optional: create .feature-requests.json in any repo root:"
echo '  {"project": "my-app", "apiUrl": "http://127.0.0.1:8120/api/requests"}'
