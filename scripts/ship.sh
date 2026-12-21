#!/usr/bin/env bash
# Ships the current work to production in one step (ADR 0005):
#
#   1. commits any pending change with the given message;
#   2. bumps packages/thinker to the next patch (or minor/major) version and
#      writes docs/releases/X.Y.Z.md from the commit subjects since the last tag;
#   3. builds and pushes linux/amd64 and linux/arm64 sequentially by digest
#      (untagged) from a clean worktree BEFORE pushing main or creating the tag,
#      using a per-arch local buildx cache (with --pull, never --no-cache);
#   4. lands everything on main (direct push or squash-merged PR), tags vX.Y.Z
#      and pushes the tag;
#   5. assembles the multi-arch manifest via `docker buildx imagetools create`
#      with tags X.Y.Z, X.Y, latest and sha-<short>, then creates the GitHub
#      release marked latest. Needs a local `docker login` to Docker Hub.
#
# Usage: scripts/ship.sh "<conventional commit message>" [patch|minor|major]
# Env:   THINKER_BUILDER      buildx builder for local publish (default desktop-linux)
#        THINKER_BUILDX_CACHE base dir for per-arch local cache (default ~/.cache/thinker-buildx)
set -euo pipefail

msg=${1:?usage: scripts/ship.sh "<conventional commit message>" [patch|minor|major]}
bump=${2:-patch}
cd "$(git rev-parse --show-toplevel)"

branch=$(git rev-parse --abbrev-ref HEAD)
# Everything the publish step needs is checked before anything is pushed: a
# Docker or buildx failure must stop before main or any tag is published.
builder=${THINKER_BUILDER:-desktop-linux}
cache_root=${THINKER_BUILDX_CACHE:-$HOME/.cache/thinker-buildx}
for tool in docker jq gh; do
  command -v "$tool" >/dev/null || { echo "ship.sh needs $tool on PATH" >&2; exit 1; }
done
docker buildx inspect "$builder" >/dev/null 2>&1 \
  || { echo "buildx builder '$builder' is not available: start Docker before shipping" >&2; exit 1; }
git fetch -q origin main --tags

if [ -n "$(git status --porcelain)" ]; then
  git add -A
  git commit -q -m "$msg"
fi
git rebase -q origin/main

last=$(git describe --tags --abbrev=0 --match 'v[0-9]*' origin/main 2>/dev/null || true)
npm version "$bump" --no-git-tag-version --workspace packages/thinker >/dev/null
ver=$(node -p "require('./packages/thinker/package.json').version")
# The one-click deploy templates follow the minor tag this release publishes.
scripts/pin-deploy-image.sh "${ver%.*}"

notes="docs/releases/$ver.md"
{
  echo "# Thinker $ver"
  echo
  echo '```bash'
  echo "docker pull tmsoftbrasil/thinker:$ver"
  echo '```'
  echo
  echo "## Mudanças"
  echo
  git log --no-merges --format='- %s' ${last:+"$last"..}HEAD | grep -v '^- chore(release)' || echo "- $msg"
} > "$notes"

git add -A
git commit -q -m "chore(release): version $ver"

# Build and push each architecture sequentially by digest BEFORE pushing main
# or any git tag. A Docker/OOM failure aborts here with nothing published on GitHub.
image=tmsoftbrasil/thinker
candidate=$(git rev-parse HEAD)
work_root=$(mktemp -d)
src="$work_root/thinker-v$ver"
git worktree add -q --detach "$src" "$candidate"
cleanup() {
  git worktree remove --force "$src" 2>/dev/null || true
  rm -rf "$work_root"
}
trap cleanup EXIT

build_arch_digest() {
  local arch=$1
  local platform="linux/$arch"
  local cache_dir="$cache_root-$arch"
  local cache_next="$cache_dir.new"
  local meta_file="$work_root/meta-$arch.json"
  rm -rf "$cache_next"
  mkdir -p "$(dirname "$cache_dir")"

  local cache_from_args=()
  if [ -d "$cache_dir" ]; then
    cache_from_args=(--cache-from "type=local,src=$cache_dir")
  fi

  echo "Building $image:$ver for $platform locally (by digest)..." >&2
  docker buildx build --builder "$builder" \
    --platform "$platform" --pull \
    ${cache_from_args[@]+"${cache_from_args[@]}"} \
    --cache-to "type=local,dest=$cache_next,mode=max" \
    -f "$src/docker/Dockerfile" \
    --output "type=image,name=$image,push-by-digest=true,name-canonical=true,push=true" \
    --metadata-file "$meta_file" \
    --label org.opencontainers.image.title=thinker \
    --label "org.opencontainers.image.version=$ver" \
    --label "org.opencontainers.image.revision=$candidate" \
    --label org.opencontainers.image.source=https://github.com/patrickbrandao/thinker \
    --label org.opencontainers.image.licenses=MIT \
    "$src" >&2

  # Rotate local build cache atomically to prevent unbounded cache growth.
  rm -rf "$cache_dir"
  mv "$cache_next" "$cache_dir"

  local arch_digest
  arch_digest=$(jq -er '."containerimage.digest"' "$meta_file")
  printf '%s' "$arch_digest"
}

amd64_digest=$(build_arch_digest amd64)
arm64_digest=$(build_arch_digest arm64)

if git push -q origin HEAD:refs/heads/main 2>/dev/null; then
  landed=$(git rev-parse HEAD)
else
  # main is protected: go through a PR and merge it at once.
  pr_branch="ship/v$ver"
  git push -q origin "HEAD:refs/heads/$pr_branch"
  gh pr create --base main --head "$pr_branch" --title "$msg" \
    --body "Shipped by scripts/ship.sh as v$ver." >/dev/null
  gh pr merge "$pr_branch" --squash --delete-branch 2>/dev/null \
    || gh pr merge "$pr_branch" --squash --delete-branch --auto
  for _ in $(seq 120); do
    [ "$(gh pr view "$pr_branch" --json state -q .state)" = MERGED ] && break
    sleep 15
  done
  [ "$(gh pr view "$pr_branch" --json state -q .state)" = MERGED ] \
    || { echo "PR for v$ver did not merge in 30 minutes" >&2; exit 1; }
  git fetch -q origin main
  landed=$(git rev-parse origin/main)
fi

git tag -a "v$ver" -m "Thinker $ver" "$landed"
git push -q origin "refs/tags/v$ver"

if [ "$branch" = main ]; then
  git fetch -q origin main
  git reset -q --hard origin/main
fi

echo "Publishing multi-arch manifest for $image:$ver..."
docker buildx imagetools create \
  -t "$image:$ver" \
  -t "$image:${ver%.*}" \
  -t "$image:latest" \
  -t "$image:sha-${landed:0:7}" \
  "$image@$amd64_digest" \
  "$image@$arm64_digest"

digest=$(docker buildx imagetools inspect "$image:$ver" --format '{{json .Manifest}}' | jq -r .digest)
platforms=$(docker buildx imagetools inspect "$image:$ver" --format '{{json .Manifest}}' \
  | jq -r '[.manifests[].platform | select(.os != "unknown") | .os + "/" + .architecture] | sort | join(",")')
[ "$platforms" = "linux/amd64,linux/arm64" ] \
  || { echo "Unexpected platforms for $image:$ver: $platforms" >&2; exit 1; }

release_notes="$work_root/release-notes.md"
{
  cat "$src/docs/releases/$ver.md"
  echo
  echo "## Imagem Docker"
  echo
  echo '```'
  echo "docker pull $image:$ver"
  echo "# $image@$digest"
  echo '```'
} > "$release_notes"
# Relative links (../usuario/x.md) break on the release page; point them at the tag.
sed -i.bak -E "s#\]\(\.\./#](https://github.com/patrickbrandao/thinker/blob/v$ver/docs/#g" "$release_notes"
gh release create "v$ver" --verify-tag --title "Thinker $ver" --latest --notes-file "$release_notes"

echo "Shipped v$ver ($landed), $image@$digest"
