#!/bin/sh
# Packs dist/bcs-cluster-d@<version>.tgz: the tests, bcs-cluster-guide for the head unit (guide/, built in the unit's
# toolchain image from a pinned robertnisipeanu/idrive-apps), then the MGU Store's packer.
# Usage: MGU_STORE=<a clone of the MGU Store> ./build.sh      (Docker, Node 18+, git)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
: "${MGU_STORE:?set MGU_STORE to a clone of github.com/robertnisipeanu/mgu-store}"
node "$here/test/test_clusterd.js"
make -C "$here/guide" fetch
make -C "$here/guide" target
file "$here/guide/build/target/bcs-cluster-guide" | grep -q 'ELF 64-bit.*x86-64'
node "$MGU_STORE/deploy/hu" artifact "$here" --out "$here/dist"
