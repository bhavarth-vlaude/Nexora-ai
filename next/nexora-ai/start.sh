#!/bin/sh
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Install Node.js LTS from https://nodejs.org first."; exit 1; }
[ -f .env.local ] || { cp .env.example .env.local; echo "Created .env.local - add your keys to it, then run this again. Starting in demo mode now."; }
(sleep 2; command -v open >/dev/null && open http://localhost:3000 || xdg-open http://localhost:3000 >/dev/null 2>&1) &
exec node server.js
