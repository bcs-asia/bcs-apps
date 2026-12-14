#!/usr/bin/env python3
"""BCS's own copies of the cluster tools: renames a tree of Robert Nisipeanu's idrive-apps native/cluster-render and
native/waze-on-cluster (GPL-3.0-or-later; MPL-2.0 for cluster-render's client parts) to BCS's ids, in place.

    cluster-render   -> bcs-cluster-render   (ids, units, sockets /dev/shm/bcs-cluster-render, /var/opt, /run, logs)
    waze-on-cluster  -> bcs-cluster-map      (same)

File contents (text files) and file / folder names. Copyright lines and licences stay as they are. Used for the fork
itself (id7/native/bcs-cluster-render, id7/native/bcs-cluster-map, from upstream commit UPSTREAM in FORK.md) and by
fork_history.py, which gives the tests the earlier releases they upgrade from, renamed the same way.

    python3 tools/fork_rename.py <folder>...
"""
import os, re, sys

R_RENDER = re.compile(r'(?<!bcs-)cluster-render')
R_MAP = re.compile(r'waze-on-cluster')


def rename_text(s):
    return R_MAP.sub('bcs-cluster-map', R_RENDER.sub('bcs-cluster-render', s))


def rename_tree(root):
    changed = 0
    for dp, dn, fn in os.walk(root):
        for f in fn:
            p = os.path.join(dp, f)
            if os.path.islink(p):
                continue
            b = open(p, 'rb').read()
            try:
                s = b.decode('utf-8')
            except UnicodeDecodeError:
                continue
            if '\0' in s:
                continue
            t = rename_text(s)
            if t != s:
                with open(p, 'w', encoding='utf-8', newline='') as o:
                    o.write(t)
                changed += 1
    for dp, dn, fn in os.walk(root, topdown=False):
        for f in fn + dn:
            nf = rename_text(f)
            if nf != f:
                os.rename(os.path.join(dp, f), os.path.join(dp, nf))
    return changed


if __name__ == '__main__':
    for d in sys.argv[1:]:
        print('%s: %d files' % (d, rename_tree(d)))
