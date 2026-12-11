#!/usr/bin/env bash
# Decide whether CI may reuse the versioned DB tool tag or must rebuild the DB tool.
#
#   check-db-tool-tag.sh IMAGE_REF HEAD_SHA
#
# The versioned tag (backend-db-init:schema-v<N>) is promoted only after a full main gate.
# If the main run that changed a DB tool input fails a gate, the tag keeps the old DB tool,
# and later commits whose own diff does not touch DB tool inputs would reuse it. So the tag
# is reusable only when it exists, carries the commit it was built from in its
# org.opencontainers.image.revision label, and no DB tool input (the same list as
# detect-ci-changes.sh) differs between that commit and HEAD_SHA. Anything else rebuilds.
#
# Output: rebuild=true|false (to $GITHUB_OUTPUT when set, else stdout).
# Exit != 0 only when the comparison itself cannot be made (bad arguments, missing
# HEAD_SHA, git diff failure); an unreadable tag or label rebuilds instead.
set -euo pipefail
[[ $# == 2 ]] || { echo 'Usage: check-db-tool-tag.sh IMAGE_REF HEAD_SHA' >&2; exit 2; }
image=$1 head=$2
[[ "$head" =~ ^[0-9a-f]{40}$ ]] || { echo 'Expected a full head commit SHA.' >&2; exit 2; }
git cat-file -e "$head^{commit}" 2>/dev/null || {
  echo "FAIL: commit $head is not available in this checkout; cannot check the DB tool tag." >&2
  exit 1
}

emit() {
  if [[ -n ${GITHUB_OUTPUT:-} ]]; then
    printf 'rebuild=%s\n' "$1" >> "$GITHUB_OUTPUT"
  else
    printf 'rebuild=%s\n' "$1"
  fi
}

rebuild() {
  echo "::notice::$image $1; treating the DB tool as changed."
  emit true
  exit 0
}

# .Image is one image config for a single-platform index, or a platform -> config map.
if ! image_json=$(docker buildx imagetools inspect "$image" --format '{{json .Image}}'); then
  rebuild 'is not published or cannot be read'
fi
revision=$(jq -r 'if has("config") then . else .["linux/amd64"] end | .config.Labels["org.opencontainers.image.revision"] // empty' <<< "$image_json" 2>/dev/null) || revision=''
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || rebuild 'has no usable org.opencontainers.image.revision label'
git cat-file -e "$revision^{commit}" 2>/dev/null || rebuild "was built from $revision, which is not in this checkout"

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
scope=$(GITHUB_OUTPUT='' bash "$script_dir/detect-ci-changes.sh" "$revision" "$head")
if grep -qx 'database_tool_changed=true' <<< "$scope"; then
  rebuild "is stale: DB tool inputs changed between its revision $revision and $head"
fi
grep -qx 'database_tool_changed=false' <<< "$scope" || {
  echo 'FAIL: detect-ci-changes.sh produced no database_tool_changed result.' >&2
  exit 1
}
echo "$image was built from $revision; no DB tool input changed since, reusing it."
emit false
