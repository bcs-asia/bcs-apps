#!/usr/bin/env python3
"""Joins release folders (each: catalog.json and the files it names) into one, for the release `nav`: BCS NAV's and BCS CLUSTER's.
Every package and icon is checked against its catalog's sha256; a file no catalog names, or an id listed twice, stops it.

  python3 tools/release_join.py OUT DIR [DIR ...]
"""
import hashlib, json, os, shutil, sys

BASE = 'https://github.com/bcs-asia/bcs-apps/releases/download/nav/'


def main(out, dirs):
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    comps = []
    for d in dirs:
        cat = json.load(open(os.path.join(d, 'catalog.json')))
        named = {'catalog.json'}
        for c in cat['components']:
            if any(c['id'] == o['id'] for o in comps):
                sys.exit('release_join.py: %s is listed twice' % c['id'])
            a = c['artifact']
            if not a['url'].startswith(BASE):
                sys.exit('release_join.py: %s: not an address of the release nav: %s' % (c['id'], a['url']))
            want = [(a['url'][len(BASE):], a['sha256'], a['size'])]
            if c.get('icon'):
                want.append((c['icon'], c['iconSha256'], None))
            for name, sha, size in want:
                data = b''
                if os.path.basename(name) == name and os.path.isfile(os.path.join(d, name)):
                    data = open(os.path.join(d, name), 'rb').read()
                if hashlib.sha256(data).hexdigest() != sha or size not in (None, len(data)):
                    sys.exit('release_join.py: %s: %s is missing or not what the list says' % (c['id'], name))
                shutil.copy(os.path.join(d, name), os.path.join(out, name))
                named.add(name)
            comps.append(c)
        more = sorted(set(os.listdir(d)) - named)
        if more:
            sys.exit('release_join.py: %s: not in its list: %s' % (d, ', '.join(more)))
    with open(os.path.join(out, 'catalog.json'), 'w') as f:
        json.dump({'schema': 2, 'components': comps}, f, indent=2)
        f.write('\n')
    for c in comps:
        print('%-20s %s' % (c['id'], c['version']))


if __name__ == '__main__':
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2:])
