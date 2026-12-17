#!/bin/sh
# Local demo only. See the header of demo.py. Needs uv and Google Chrome.
set -eu
cd "$(dirname "$0")/../.."
exec uv run --quiet --no-project --with 'playwright>=1.48' python3 -u infra/dev/demo.py "$@"
