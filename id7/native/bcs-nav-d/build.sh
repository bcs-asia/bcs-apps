#!/bin/sh
# Packs dist/bcs-nav-d@<version>.tgz: the tests, bcs-nav-guide for the head unit (guide/, built in
# bcs-nav-render's toolchain image from bcs-nav-map's sources), then the MGU Store's packer.
# Usage: MGU_STORE=<a clone of the MGU Store> ./build.sh      (Docker, Node 18+, git)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
: "${MGU_STORE:?set MGU_STORE to bcs-tools/ of github.com/bcs-asia/app-store}"
node "$here/test/test_clusterd.js"
node "$here/test/test_vitals.js"
node "$here/test/test_early.js"
make -C "$here/guide" target
file "$here/guide/build/target/bcs-nav-guide" | grep -q 'ELF 64-bit.*x86-64'
node "$MGU_STORE/deploy/hu" artifact "$here" --out "$here/dist"
