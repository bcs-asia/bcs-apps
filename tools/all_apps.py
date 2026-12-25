#!/usr/bin/env python3
"""The release `catalog` of bcs-asia/bcs-apps: what a car sees when its owner adds the source `bcs-asia/bcs-apps` in another Store.

  python3 tools/all_apps.py <out> [--from DIR]     <out>/catalog.json (and the icons); exit 3: nothing changed since the one published

BCS's apps work only beside BCS Store (their store_lock.js). A car with another Store got them without it, and locked. Here every app
requires bcs_store, which is listed too, with BCS Tools, so one press installs the lot; each app's description says so before the press.
Cars with BCS Store do not read this list: they have one list per head unit (id7, id8, nav), which stay as they are, and BCS Store
drops this source once it runs; what came from here then updates from those and from bcs-asia/app-store (the updater goes by the title).

Nothing is built or copied: the packages are the published ones, at their own addresses with their sha256. --from: a folder with
store.json, id7.json, id8.json and nav.json instead of the published lists.
"""
import argparse, json, os, re, sys, urllib.parse, urllib.request

STORE = 'https://github.com/bcs-asia/app-store/releases/download/catalog/catalog.json'
HERE = 'https://github.com/bcs-asia/bcs-apps/releases/download/%s/'
TAGS = ('id7', 'id8', 'nav')
STORE_ID, STORE_TITLE = 'bcs_store', 'BCS STORE'
# any Store that brings BCS Tools will do: a newer one is not demanded, or a car whose Store updates from elsewhere could not install the app
STORE_MIN = '3.4.58'
NOTE = ' (installs BCS Store with it)'


def get(url, missing=False):
    try:
        with urllib.request.urlopen(url, timeout=60) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        if missing and e.code == 404:
            return None
        raise


def key(c):
    return tuple(int(n) for n in c['version'].split('.'))


def absolute(c, base):
    a = dict(c['artifact'])
    a['url'] = urllib.parse.urljoin(base, a['url'])
    if not a['url'].startswith('https://github.com/bcs-asia/') or not re.fullmatch('[0-9a-f]{64}', a['sha256']) or not a['size'] > 0:
        sys.exit('all_apps.py: %s: not a published BCS package: %s' % (c['id'], a))
    return dict(c, artifact=a)


def merge(store, lists):
    out = {}
    for c in store['components']:
        c = absolute(c, STORE)
        if c['id'] == STORE_ID:
            c['title'] = STORE_TITLE      # the installed app's own title, by which it finds its updates once this source is gone
        out[c['id']] = c
    if STORE_ID not in out or 'bcs-tools' not in out:
        sys.exit('all_apps.py: no BCS Store or BCS Tools in its list')
    for tag, cat in lists:
        for c in cat['components']:
            c = absolute(c, HERE % tag)
            if c['id'] in (STORE_ID, 'bcs-tools'):
                sys.exit('all_apps.py: %s lists %s' % (tag, c['id']))
            if c['kind'] == 'app':
                c['requires'] = dict(c.get('requires') or {}, **{STORE_ID: STORE_MIN})
                c['description'] = (c.get('description') or c['title']) + NOTE
            o = out.get(c['id'])
            if o:       # bcs-node22, for both head units: one row, the newer package
                hmi = sorted(set(o.get('mguHmi') or ['ID7', 'ID8']) | set(c.get('mguHmi') or ['ID7', 'ID8']))
                c = dict(c if key(c) > key(o) else o, mguHmi=hmi)
            out[c['id']] = c
    return {'schema': 2, 'components': list(out.values())}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('out')
    ap.add_argument('--from', dest='src')
    a = ap.parse_args()
    if a.src:
        read = lambda n: json.load(open(os.path.join(a.src, n + '.json')))
        store, lists = read('store'), [(t, read(t)) for t in TAGS]
    else:
        store, lists = json.loads(get(STORE)), [(t, json.loads(get(HERE % t + 'catalog.json'))) for t in TAGS]
    cat = merge(store, lists)
    os.makedirs(a.out, exist_ok=True)
    text = json.dumps(cat, indent=2, ensure_ascii=False) + '\n'
    if not a.src:
        icons = {c['icon']: (STORE if c['id'] == STORE_ID else HERE % next(t for t, l in lists if any(x['id'] == c['id'] for x in l['components'])))
                 for c in cat['components'] if c.get('icon') and not c['icon'].startswith('https://')}
        for n, base in icons.items():
            open(os.path.join(a.out, n), 'wb').write(get(urllib.parse.urljoin(base, n)))
        old = get(HERE % 'catalog' + 'catalog.json', missing=True)
        if old is not None and old.decode() == text:
            print('nothing changed')
            sys.exit(3)
    open(os.path.join(a.out, 'catalog.json'), 'w', encoding='utf-8').write(text)
    for c in cat['components']:
        print('%-5s %-22s %-9s %s' % (c['kind'], c['id'], c['version'], '+'.join(c.get('mguHmi') or [])))


if __name__ == '__main__':
    main()
