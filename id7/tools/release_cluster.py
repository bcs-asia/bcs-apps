#!/usr/bin/env python3
"""Lays out the BCS Store catalog of BCS CLUSTER (iDrive 7) in dist/release-cluster/: catalog.json, the app's OAP
package (without node_modules/oap-sdk: the head unit makes it from an app already on the car), the bcs-cluster-d tool
and the icon. Upload every file as an asset of the GitHub release tagged `cluster` of bcs-asia/bcs-apps; the Store
reads https://github.com/bcs-asia/bcs-apps/releases/download/cluster/catalog.json.

The tool requires Maps on cluster's tools (waze-on-cluster, cluster-render) and mgu-deploy: they come from
robertnisipeanu/idrive-apps and robertnisipeanu/mgu-store, sources the BCS Store lists; they are never repacked here.

Build first:  python3 kit/tools/build.py bcs_cluster
              (cd native/bcs-cluster-d && MGU_STORE=... ./build.sh)
Then:         python3 tools/release_cluster.py [--base URL]
"""
import argparse, json, os, shutil, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from release import strip_sdk, mark_uninstallable, artifact, sha256  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO, TAG, APP, TOOL = 'bcs-asia/bcs-apps', 'cluster', 'bcs_cluster', 'bcs-cluster-d'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='https://github.com/%s/releases/download/%s/' % (REPO, TAG))
    a = ap.parse_args()
    mtime = int(os.environ.get('SOURCE_DATE_EPOCH', '0'))
    out = os.path.join(ROOT, 'dist', 'release-cluster')
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    app = json.load(open(os.path.join(ROOT, 'apps', APP, 'app.json')))
    tool = json.load(open(os.path.join(ROOT, 'native', TOOL, 'component.json')))
    pkg = os.path.join(ROOT, 'dist', '%s@%s.tgz' % (APP, app['version']))
    if not os.path.isfile(pkg):
        sys.exit('release_cluster.py: %s missing (python3 kit/tools/build.py %s)' % (pkg, APP))
    strip_sdk(pkg, os.path.join(out, os.path.basename(pkg)), mtime)
    for f in (pkg, pkg[:-4] + '.mgu'):   # they hold BMW's oap-sdk: never uploaded
        if os.path.exists(f):
            os.remove(f)
    kit = os.path.join(ROOT, 'native', TOOL, 'dist', '%s@%s.tgz' % (TOOL, tool['version']))
    if not os.path.isfile(kit):
        sys.exit('release_cluster.py: %s missing (cd native/%s && ./build.sh)' % (kit, TOOL))
    shutil.copy(kit, out)
    mark_uninstallable(os.path.join(out, os.path.basename(kit)), mtime)
    icon = APP + '.png'
    shutil.copy(os.path.join(ROOT, 'apps', APP, 'icon.png'), os.path.join(out, icon))
    comps = [{
        'id': APP, 'kind': 'app', 'title': app['title'], 'description': app['description'], 'version': app['version'],
        'artifact': artifact(os.path.join(out, os.path.basename(pkg)), a.base),
        'requires': {TOOL: tool['version'], 'mgu-render': '0.6.11', 'mgu-inputgate': '1.0.0'},
        'uninstallable': True, 'mguHmi': ['ID7'], 'icon': icon, 'iconSha256': sha256(os.path.join(out, icon)),
    }, {
        'id': TOOL, 'kind': 'tool', 'title': tool['title'], 'description': tool['description'], 'version': tool['version'],
        'artifact': artifact(os.path.join(out, os.path.basename(kit)), a.base),
        'requires': tool.get('requires', {}), 'uninstallable': True, 'mguHmi': ['ID7'],
    }]
    with open(os.path.join(out, 'catalog.json'), 'w') as f:
        json.dump({'schema': 2, 'components': comps}, f, indent=2)
        f.write('\n')
    for n in sorted(os.listdir(out)):
        print('%10d  %s' % (os.path.getsize(os.path.join(out, n)), n))


if __name__ == '__main__':
    main()
