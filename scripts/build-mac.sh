#!/usr/bin/env bash
# Run this on a Mac to produce the universal DMG installer.
set -euo pipefail
cd "$(dirname "$0")/.."

npm install
npm run build
npx electron-builder --mac --universal --publish never

echo ""
echo "macOS installer:"
find dist -maxdepth 1 -name '*.dmg' -print

