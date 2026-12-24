#!/bin/sh
# writePatches.sh <repo>: writes each commit that our QEMU has after the one of upstream to a patch for the image.
set -e
repo=$1 qemu=$(dirname "$0")/../../src/debugger/qemu
from=$(sed -n 's/^ARG QEMU=//p' "$qemu/Dockerfile")
[ -z "$(git -C "$repo" status --porcelain)" ] || { echo "$repo has changes without a commit" >&2; exit 1; }
git -C "$repo" merge-base --is-ancestor "$from" HEAD || { echo "HEAD of $repo does not start at $from, which the Dockerfile has" >&2; exit 1; }
rm -f "$qemu"/patches/*.patch
number=1
for commit in $(git -C "$repo" rev-list --reverse "$from..HEAD"); do
  name=$(git -C "$repo" show -s --format=%f "$commit")
  git -C "$repo" show --format='%s%n%n%b' --no-color --full-index "$commit" > "$qemu/patches/$(printf %02d $number)-$name.patch"
  number=$((number + 1))
done
