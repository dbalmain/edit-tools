#!/bin/sh
# Serve the repo root on http://localhost:8017; the apps are under /web/.
#
# The apps are static -- this is a file server, not a backend. It exists
# because ES modules and `fetch` need an origin, not because anything here
# needs a process: `python3 -m http.server`, `npx serve`, or any static host
# will do exactly as well.
#
# It serves the root rather than `web/` because the pages import the editor
# package from `../editor-js/`, and vici from `../editor-js/node_modules/`
# through an import map; a server rooted at `web/` could not reach either.
set -e
cd "$(dirname "$0")"
if [ ! -d data ] || [ ! -d vendor ]; then
  echo "web/data or web/vendor is missing -- run ./web/gen.py first" >&2
  exit 1
fi
if [ ! -d ../editor-js/node_modules/@dbalmain/vici ]; then
  echo "editor-js/node_modules is missing -- run: (cd editor-js && pnpm install)" >&2
  exit 1
fi
cd ..
echo "http://localhost:${1:-8017}/web/"
exec python3 -m http.server "${1:-8017}" --bind 127.0.0.1
