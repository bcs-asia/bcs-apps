#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 BCS Automotive Solutions
"""Takes old versions off this public repository's releases; only what the cars' update lists name stays downloadable.

  GH_TOKEN=... python3 tools/hide_old_releases.py <owner/repo> [--hide]      without --hide: only says what it would do

Nothing is lost: an old release becomes a draft (seen and downloaded only by who may write here), and an old package in a release that
stays moves to a draft `old-<release>`, deleted from the public one only once its copy there is checked. The old versions' tags go too
(GitHub offers the source of every tag as a download); the draft `old-tags` keeps their commits.
Stops before any change when an update list cannot be read or names a file that is not there. Run again: does what is left.
The same file in bcs-asia/app-store and bcs-asia/bcs-apps. Test: tools/test_hide_old_releases.py"""
import hashlib, json, os, re, subprocess, sys, tempfile, time, urllib.parse, urllib.request

LISTS = [('bcs-asia/app-store', 'catalog'), ('bcs-asia/app-store', 'tools'), ('bcs-asia/bcs-apps', 'catalog'),
         ('bcs-asia/bcs-apps', 'id7'), ('bcs-asia/bcs-apps', 'id8'), ('bcs-asia/bcs-apps', 'nav')]     # what cars read
RETIRED = ['nav-dev']                       # an old channel: its successor is private
VERSION = re.compile(r'^v(\d+)\.(\d+)\.(\d+)$')
PACKAGE = re.compile(r'\.(tgz|zip)$')


class GitHub:
    def api(self, method, path, fields=None):
        r = subprocess.run(['gh', 'api', '-X', method, path] + (['--input', '-'] if fields is not None else []),
                           input=json.dumps(fields).encode() if fields is not None else None, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        if r.returncode:
            raise RuntimeError('%s %s: %s' % (method, path, r.stderr.decode(errors='replace').strip()[:300]))
        return json.loads(r.stdout) if r.stdout.strip() else None

    def pages(self, path):
        out, n = [], 1
        while True:
            got = self.api('GET', '%s?per_page=100&page=%d' % (path, n))
            out += got
            if len(got) < 100:
                return out
            n += 1

    def download(self, url):
        with urllib.request.urlopen(url, timeout=120) as r:
            return r.read()

    def upload(self, release, name, data):
        with tempfile.NamedTemporaryFile() as f:
            f.write(data)
            f.flush()
            url = release['upload_url'].split('{')[0] + '?name=' + urllib.parse.quote(name)
            r = subprocess.run(['gh', 'api', '-X', 'POST', url, '-H', 'Content-Type: application/octet-stream', '--input', f.name],
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        if r.returncode:
            raise RuntimeError('upload %s: %s' % (name, r.stderr.decode(errors='replace').strip()[:300]))
        return json.loads(r.stdout)


def named(gh):
    """{(repo, release, file)} that the update lists name."""
    out = set()
    for repo, tag in LISTS:
        cat = json.loads(gh.download('https://github.com/%s/releases/download/%s/catalog.json' % (repo, tag)))
        if not cat.get('components'):
            raise RuntimeError('%s %s: an empty update list' % (repo, tag))
        for c in cat['components']:
            a = c['artifact']
            url = a.get('url')
            if url and '://' in url:
                m = re.match(r'https://github\.com/([^/]+/[^/]+)/releases/download/([^/]+)/([^/?]+)$', url)
                if not m:
                    raise RuntimeError('%s: not a release file: %s' % (c['id'], url))
                out.add((m.group(1), m.group(2), urllib.parse.unquote(m.group(3))))
            else:
                out.add((repo, tag, url or a['name']))       # beside its list
    return out


def plan(repo, releases, keep):
    """(releases to hide, [(release, asset)] to move, the version that stays)"""
    live = [r for r in releases if not r['draft']]
    have = {(repo, r['tag_name'], a['name']) for r in live for a in r['assets']}
    gone = sorted(k for k in keep if k[0] == repo and k not in have)
    if gone:
        raise RuntimeError('an update list names a file that is not there: %s' % gone[:5])
    versions = [tuple(map(int, VERSION.match(r['tag_name']).groups())) for r in live if VERSION.match(r['tag_name'])]
    last = 'v%d.%d.%d' % max(versions) if versions else None
    hide, move = [], []
    for r in live:
        t = r['tag_name']
        if (VERSION.match(t) and t != last) or t in RETIRED:
            if any(k[:2] == (repo, t) for k in keep):
                raise RuntimeError('an update list still reads ' + t)
            hide.append(r)
        elif t != last:
            if not any(k[:2] == (repo, t) for k in keep):
                continue            # nothing is known about it
            move += [(r, a) for a in r['assets'] if PACKAGE.search(a['name']) and (repo, t, a['name']) not in keep]
    return hide, move, last


def draft(gh, base, releases, tag, title):
    for r in releases:
        if r['draft'] and r['tag_name'] == tag:
            return r
    r = gh.api('POST', base + '/releases', dict(tag_name=tag, name=title, draft=True, body='Not public. Made by tools/hide_old_releases.py.'))
    r.setdefault('assets', [])
    releases.append(r)
    return r


def copy_in(gh, d, name, data):
    sha = 'sha256:' + hashlib.sha256(data).hexdigest()
    old = next((a for a in d['assets'] if a['name'] == name), None)
    if old:
        if old['size'] == len(data) and old.get('digest') == sha:
            return
        raise RuntimeError('%s has another %s already' % (d['tag_name'], name))
    a = gh.upload(d, name, data)
    if a.get('state') != 'uploaded' or a['size'] != len(data) or a.get('digest') != sha:
        raise RuntimeError('the copy of %s is not right: nothing deleted' % name)
    d['assets'].append(a)


def main(repo, doit, gh=None, pause=1.0, say=print):
    gh = gh or GitHub()
    if repo not in {r for r, _ in LISTS}:
        raise RuntimeError('not a repository this is for: ' + repo)
    base = 'repos/' + repo
    keep = named(gh)
    releases = gh.pages(base + '/releases')
    hide, move, last = plan(repo, releases, keep)
    tags = [t for t in gh.pages(base + '/tags') if (VERSION.match(t['name']) and last and t['name'] != last) or t['name'] in RETIRED]
    say('Stays public: ' + ', '.join(sorted({k[1] + '/' + k[2] for k in keep if k[0] == repo})) + (', release ' + last if last else ''))
    say('Old releases to hide (%d): %s' % (len(hide), ', '.join(r['tag_name'] for r in hide)))
    say('Old packages to hide (%d): %s' % (len(move), ', '.join(r['tag_name'] + '/' + a['name'] for r, a in move)))
    say('Old tags to remove (%d)' % len(tags))
    if not doit:
        say('PREVIEW ONLY: nothing was changed.')
        return
    for r, a in move:
        data = gh.download(a['browser_download_url'])
        if len(data) != a['size'] or (a.get('digest') and a['digest'] != 'sha256:' + hashlib.sha256(data).hexdigest()):
            raise RuntimeError('%s did not download whole' % a['name'])
        copy_in(gh, draft(gh, base, releases, 'old-' + r['tag_name'], 'Old packages of ' + r['tag_name']), a['name'], data)
        gh.api('DELETE', '%s/releases/assets/%d' % (base, a['id']))
        say('hidden: %s/%s' % (r['tag_name'], a['name']))
        time.sleep(pause)
    for r in hide:
        got = gh.api('PATCH', '%s/releases/%d' % (base, r['id']), dict(draft=True))
        if not got.get('draft'):
            raise RuntimeError(r['tag_name'] + ' is still public')
        say('hidden: ' + r['tag_name'])
        time.sleep(pause)
    if tags:
        text = ''.join('%s %s\n' % (t['commit']['sha'], t['name']) for t in tags).encode()
        copy_in(gh, draft(gh, base, releases, 'old-tags', 'Commits of the removed tags'), 'tags-%s.txt' % hashlib.sha256(text).hexdigest()[:8], text)
        for t in tags:
            gh.api('DELETE', '%s/git/refs/tags/%s' % (base, t['name']))
            time.sleep(pause)
    left = plan(repo, gh.pages(base + '/releases'), named(gh))        # also: every file the cars need is there
    if left[0] or left[1]:
        raise RuntimeError('some old files are still public; run it again')
    say('DONE: only the latest versions are public.')


if __name__ == '__main__':
    if len(sys.argv) < 2 or sys.argv[1].startswith('-') or set(sys.argv[2:]) - {'--hide'}:
        sys.exit(__doc__)
    try:
        main(sys.argv[1], '--hide' in sys.argv[2:], say=lambda s: print(s, flush=True))
    except Exception as e:
        sys.exit('STOPPED: %s' % e)
