#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# This change has been reviewed against the exact Loop commit in this workspace.
# Stop after an upstream update until the integration has been checked again.
expected=c30b5c89b1dc4151628f33f1384dd4796eaeeec2
actual=$(git -C Loop rev-parse HEAD)
if [[ "$actual" != "$expected" ]]; then
  echo "Photo carbs: Loop changed from the reviewed base. Review/rebase PhotoCarbs/loop.patch before building." >&2
  exit 1
fi
git -C Loop apply --check ../PhotoCarbs/loop.patch
git -C Loop apply ../PhotoCarbs/loop.patch
