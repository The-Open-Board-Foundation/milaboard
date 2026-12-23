#!/usr/bin/env bash
set -euo pipefail

[[ "$GITHUB_RUN_ATTEMPT" == 1 ]] || { echo "Push a new commit for a fresh review."; exit 1; }
[[ "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]]
[[ "$CHANNEL" == staging || "$CHANNEL" == latest ]]
image="ghcr.io/${GITHUB_REPOSITORY,,}"
repo="repos/$GITHUB_REPOSITORY"
expected=$(python3 scripts/release-version.py)
[[ "$expected" == "$VERSION" ]] || { echo "The release version has changed."; exit 1; }

digest() {
    docker buildx imagetools inspect "$image:$1" --format '{{.Manifest.Digest}}'
}

check_head() {
    local head
    head=$(gh api "$repo/git/ref/heads/main" --jq .object.sha)
    [[ "$head" == "$GITHUB_SHA" ]] || { echo "Main has changed."; exit 1; }
}

publish() {
    check_head
    docker buildx imagetools create --prefer-index=false --tag "$image:$1" "$image@$DIGEST"
    [[ "$(digest "$1")" == "$DIGEST" ]]
}

docker pull "$image@$DIGEST"
revision=$(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image@$DIGEST")
[[ "$revision" == "$GITHUB_SHA" ]] || { echo "The image is for another commit."; exit 1; }

version_tag="$VERSION-rc.$GITHUB_RUN_NUMBER"
if [[ "$CHANNEL" == latest ]]; then
    [[ "$(digest staging)" == "$DIGEST" && "$(digest "$version_tag")" == "$DIGEST" ]] ||
        { echo "The staging or candidate digest has changed."; exit 1; }
    version_tag="$VERSION"
fi

# Only a missing manifest permits creation. Fail closed on registry errors.
if existing=$(digest "$version_tag" 2>&1); then
    [[ "$existing" == "$DIGEST" ]] || { echo "Version tag already in use."; exit 1; }
else
    case "$existing" in
        *"$image:$version_tag: not found"|*"manifest unknown"*) ;;
        *) echo "$existing" >&2; exit 1 ;;
    esac
fi

if [[ "$CHANNEL" == latest ]]; then
    # Reserve the version atomically. Never update or delete an existing ref.
    check_head
    gh api --method POST "$repo/git/refs" -f ref="refs/tags/v$VERSION" -f sha="$GITHUB_SHA" --silent
fi
if [[ "$existing" != "$DIGEST" ]]; then
    publish "$version_tag"
fi
publish "$CHANNEL"
if [[ "$CHANNEL" == latest ]]; then
    check_head
    gh release create "v$VERSION" --verify-tag --generate-notes --title "Milaboard $VERSION"
fi
echo "digest=$DIGEST" >> "$GITHUB_OUTPUT"
printf 'Published `%s:%s` and `:%s` at `%s`. Check the running digest and health on the host.\n' \
    "$image" "$version_tag" "$CHANNEL" "$DIGEST" >> "$GITHUB_STEP_SUMMARY"
