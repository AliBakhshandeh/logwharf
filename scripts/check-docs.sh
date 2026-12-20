#!/usr/bin/env bash
# Fails when source code changed between <base> and <head> but CHANGELOG.md did not.
# Usage: scripts/check-docs.sh <base> [head]
set -euo pipefail

base=$1
head=${2:-HEAD}
changed=$(git diff --name-only "$base...$head")

code=$(grep '^src/' <<<"$changed" || true)
if [[ -z $code ]]; then
  echo "No source change: nothing to document."
  exit 0
fi

if grep -qx 'CHANGELOG.md' <<<"$changed"; then
  echo "Source changed and CHANGELOG.md is updated."
  exit 0
fi

echo "::error::Source changed but CHANGELOG.md did not. Follow the documentation contract in AGENTS.md, or add the no-docs label if users are not affected."
echo "Changed source files:"
echo "$code"
exit 1
