#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
project="slook-test-$(date +%s)-$$"
compose() {
    docker compose -p "$project" -f compose.test.yaml "$@"
}
cleanup() {
    compose down --volumes
}
trap cleanup EXIT
trap 'exit 1' INT TERM
compose run --build --rm -T storage-test
