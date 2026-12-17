#!/usr/bin/env bash
# Publish web/dist to the gh-pages branch. Run from anywhere; needs web/public/tiles
# (see README, "Build") and push access to origin.
set -euo pipefail

repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
sha=$(git -C "$repo" rev-parse --short HEAD)
remote=$(git -C "$repo" remote get-url origin)
work=$(mktemp -d "${TMPDIR:-/tmp}/geomorph-pages.XXXXXX")
trap 'rm -rf "$work"' EXIT

pnpm --dir "$repo/web" build

# Start from the published branch so this is a plain fast-forward push, never a force.
git clone --quiet --branch gh-pages --single-branch "$remote" "$work/pages"
cp -r "$repo/web/dist/." "$work/pages/"
touch "$work/pages/.nojekyll"

git -C "$work/pages" add -A
git -C "$work/pages" commit --quiet -m "Deploy web app (main $sha)"
git -C "$work/pages" push --quiet origin gh-pages
echo "pushed gh-pages for main $sha"
