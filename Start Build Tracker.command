#!/bin/sh
# Mac and Linux
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Node.js is missing. Get it from https://nodejs.org, then open this file again."; exit 1; }
node tracker.js start --open
