#!/bin/bash
# Double-click in Finder: starts a local server and opens the Three.js spine in the browser.
cd "$(dirname "$0")"
exec python3 serve.py 8771
