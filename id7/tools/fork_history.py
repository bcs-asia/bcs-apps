#!/usr/bin/env python3
"""The earlier releases bcs-cluster-map's tests upgrade from, for BCS's fork.

The patcher's tests (native/bcs-cluster-map/patch/test: earlier_patcher.js, rollback*, recovery) run the code of
earlier releases against this one: a car can hold what an earlier release wrote. BCS's fork has the same history as
the code it came from, so its earlier releases are Robert Nisipeanu's waze-on-cluster@<v> releases with BCS's names
(fork_rename.py). This makes a local git repository (default native/bcs-cluster-map/build/history; never pushed)
with one commit per release, tagged bcs-cluster-map@<v>, holding native/bcs-cluster-map and native/bcs-cluster-render
as they were then, renamed. The tests find it through release_tags.js (BCS_MAP_HISTORY).

    python3 tools/fork_history.py [--out DIR] [--upstream URL]
Needs git and the network (github.com) once; later runs add only new tags.
"""
import argparse, os, shutil, subprocess, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fork_rename import rename_tree  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def git(args, cwd, **kw):
    return subprocess.run(['git'] + args, cwd=cwd, check=True, stdout=subprocess.PIPE, text=True, **kw).stdout


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(ROOT, 'native', 'bcs-cluster-map', 'build', 'history'))
    ap.add_argument('--upstream', default='https://github.com/robertnisipeanu/idrive-apps')
    a = ap.parse_args()
    out = a.out
    if not os.path.isdir(os.path.join(out, '.git')):
        os.makedirs(out, exist_ok=True)
        git(['init', '-q'], out)
        git(['config', 'user.name', 'bcs-fork-history'], out)
        git(['config', 'user.email', 'history@bcs.invalid'], out)
        git(['remote', 'add', 'upstream', a.upstream], out)
    git(['fetch', '-q', '--filter=blob:none', 'upstream', '+refs/tags/waze-on-cluster@*:refs/upstream/waze-on-cluster@*'], out)
    ups = [r.split('refs/upstream/')[1] for r in git(['for-each-ref', '--format=%(refname)', 'refs/upstream/'], out).split()]
    have = set(git(['tag', '-l', 'bcs-cluster-map@*'], out).split())
    made = 0
    for u in sorted(ups):
        v = u.split('@', 1)[1]
        tag = 'bcs-cluster-map@' + v
        if tag in have:
            continue
        with tempfile.TemporaryDirectory() as tmp:
            arch = subprocess.run(['git', 'archive', 'refs/upstream/' + u, 'native/waze-on-cluster', 'native/cluster-render'],
                                  cwd=out, check=True, stdout=subprocess.PIPE).stdout
            subprocess.run(['tar', '-x', '-C', tmp], input=arch, check=True)
            rename_tree(tmp)
            # the commit: an orphan tree of just these two folders
            env = dict(os.environ, GIT_INDEX_FILE=os.path.join(out, '.git', 'fork-index'), GIT_WORK_TREE=tmp, GIT_DIR=os.path.join(out, '.git'))
            subprocess.run(['git', 'read-tree', '--empty'], env=env, check=True)
            subprocess.run(['git', 'add', '-A', '.'], env=env, cwd=tmp, check=True)
            tree = subprocess.run(['git', 'write-tree'], env=env, check=True, stdout=subprocess.PIPE, text=True).stdout.strip()
            date = git(['log', '-1', '--format=%cI', 'refs/upstream/' + u], out).strip()
            c = subprocess.run(['git', 'commit-tree', tree, '-m', tag + ' (from ' + u + ', renamed)'], cwd=out, check=True, stdout=subprocess.PIPE, text=True,
                               env=dict(os.environ, GIT_AUTHOR_DATE=date, GIT_COMMITTER_DATE=date)).stdout.strip()
            git(['tag', tag, c], out)
            made += 1
    print('%s: %d release tags (%d new)' % (out, len(git(['tag', '-l', 'bcs-cluster-map@*'], out).split()), made))


if __name__ == '__main__':
    main()
