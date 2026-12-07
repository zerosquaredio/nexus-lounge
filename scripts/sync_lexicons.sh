#!/usr/bin/env bash
# The hub's copy of the protocol lexicons (build_versioned_interfaces.md
# decision 10). The vision repo's lexicons/ are the published ones; the hub
# keeps a copy of those its protocols use, so its tests can check real calls
# and messages against them.
#
#   scripts/sync_lexicons.sh          copy them from the vision repo
#   scripts/sync_lexicons.sh --check  say whether the copy differs
#
# VISION is the vision repo (default: cyberspace-framework beside this one).
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
vision="${VISION:-$here/../cyberspace-framework}"
from="$vision/lexicons/nexus/cyberspace"
to="$here/hub/control/lexicons/nexus/cyberspace"
groups=(board node space)
files=(leaf/getFile.json leaf/manifest.json)

if [ ! -d "$from" ]; then
    echo "No lexicons at $from (set VISION to the vision repo)" >&2
    exit 1
fi

if [ "${1:-}" = "--check" ]; then
    status=0
    for g in "${groups[@]}"; do
        diff -r --strip-trailing-cr "$from/$g" "$to/$g" >/dev/null || { echo "differs: $g/"; status=1; }
    done
    for f in "${files[@]}"; do
        diff -q --strip-trailing-cr "$from/$f" "$to/$f" >/dev/null || { echo "differs: $f"; status=1; }
    done
    [ $status -eq 0 ] && echo "the hub's copy matches"
    exit $status
fi

for g in "${groups[@]}"; do
    rm -rf "${to:?}/$g"
    mkdir -p "$to/$g"
    cp "$from/$g"/*.json "$to/$g/"
done
for f in "${files[@]}"; do
    mkdir -p "$(dirname "$to/$f")"
    cp "$from/$f" "$to/$f"
done
echo "copied to $to"
