#!/bin/sh
# Writes a USB stick folder for BCS Store's USB page from the release folders the build made, without needing the
# GitHub releases to exist yet:
#   <out>/mgu-repo/bcs-youtube-id7/   (catalog.json, packages, icon, mgu-copy.json)
#   <out>/mgu-repo/bcs-youtube-id8/
# Each folder's mgu-copy.json names its GitHub release catalog, so what a car installs from the stick is later
# updated over the air from that release (once it is published and added as a source in the Store).
# Usage: MGU_STORE=<clone of robertnisipeanu/mgu-store> tools/make_usb.sh <out> <id7 release dir> <id8 release dir>
#        (either release dir may be "-" to leave that head unit out)
set -eu
: "${MGU_STORE:?set MGU_STORE to a clone of github.com/robertnisipeanu/mgu-store (its deploy/mgu-install.js writes the stick)}"
out=$1; id7=$2; id8=$3
BASE=https://github.com/bcs-asia/bcs-apps/releases/download
mkdir -p "$out"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/bcs-usb.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
args=
for pair in "id7:$id7" "id8:$id8"; do
    tag=${pair%%:*}; src=${pair#*:}
    [ "$src" = - ] && continue
    [ -f "$src/catalog.json" ] || { echo "make_usb.sh: $src/catalog.json missing" >&2; exit 1; }
    d=$tmp/bcs-youtube-$tag
    cp -R "$src" "$d"
    # the packages are read from this folder: their catalog links become the file names
    python3 - "$d/catalog.json" <<'PY'
import json, sys
p = sys.argv[1]
c = json.load(open(p))
for x in c['components']:
    x['artifact']['url'] = x['artifact']['name']
json.dump(c, open(p, 'w'), indent=2)
PY
    args="$args $d"
done
# shellcheck disable=SC2086
node "$MGU_STORE/deploy/mgu-install.js" usb-repo "$out" $args
for tag in id7 id8; do
    f=$out/mgu-repo/bcs-youtube-$tag
    [ -d "$f" ] || continue
    printf '{"copyOf":"%s/%s/catalog.json"}\n' "$BASE" "$tag" > "$f/mgu-copy.json"
    echo "make_usb.sh: $f counts as $BASE/$tag/catalog.json"
done
