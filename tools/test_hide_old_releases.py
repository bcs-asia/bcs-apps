#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 BCS Automotive Solutions
"""tools/hide_old_releases.py against a GitHub in memory: python3 tools/test_hide_old_releases.py"""
import copy, hashlib, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hide_old_releases as H

A, B = 'bcs-asia/app-store', 'bcs-asia/bcs-apps'
U = 'https://github.com/%s/releases/download/%s/%s'


class Fake:
    def __init__(self):
        self.n, self.rel, self.tags, self.files, self.log, self.bad_upload = 0, {A: [], B: []}, {A: [], B: []}, {}, [], False

    def add(self, repo, tag, names, need=None):
        r = dict(id=self.id(), tag_name=tag, draft=False, assets=[], upload_url='%s#%s{?name}' % (repo, tag))
        self.rel[repo].append(r)
        self.tags[repo].append(dict(name=tag, commit=dict(sha='c' * 40)))
        for x in names:
            self.asset(repo, r, x, (tag + x).encode())
        if need:
            self.asset(repo, r, 'catalog.json', json.dumps(dict(components=[dict(id=x, artifact=dict(name=x, url=u) if u else dict(name=x)) for x, u in need])).encode())

    def id(self):
        self.n += 1
        return self.n

    def asset(self, repo, r, name, data):
        a = dict(id=self.id(), name=name, size=len(data), digest='sha256:' + hashlib.sha256(data).hexdigest(), state='uploaded', browser_download_url=U % (repo, r['tag_name'], name))
        self.files[a['id']] = data
        r['assets'].append(a)
        return copy.deepcopy(a)

    def download(self, url):
        for repo in self.rel:
            for r in self.rel[repo]:
                for a in r['assets']:
                    if a['browser_download_url'] == url and not r['draft']:
                        return self.files[a['id']]
        raise RuntimeError('404 ' + url)

    def pages(self, path):
        repo = path[6:].rsplit('/', 1)[0]
        return copy.deepcopy(self.rel[repo] if path.endswith('/releases') else self.tags[repo])

    def upload(self, release, name, data):
        if self.bad_upload:
            data = data[:-1]
        repo = release['upload_url'].split('#')[0]
        return self.asset(repo, next(r for r in self.rel[repo] if r['id'] == release['id']), name, data)

    def api(self, method, path, fields=None):
        self.log.append((method, path))
        p = path.split('/')
        repo, rest = '/'.join(p[1:3]), p[3:]
        if method == 'POST':
            r = dict(id=self.id(), tag_name=fields['tag_name'], draft=fields['draft'], assets=[], upload_url='%s#x{?name}' % repo)
            self.rel[repo].append(r)
            return copy.deepcopy(r)
        if method == 'PATCH':
            r = next(r for r in self.rel[repo] if r['id'] == int(rest[1]))
            r.update(fields)
            return copy.deepcopy(r)
        if rest[:2] == ['releases', 'assets']:
            for r in self.rel[repo]:
                r['assets'] = [a for a in r['assets'] if a['id'] != int(rest[2])]
        else:
            self.tags[repo] = [t for t in self.tags[repo] if t['name'] != rest[-1]]


def world():
    f = Fake()
    f.add(A, 'v3.5.11', ['s@3.5.11.tgz', 'x.md'])
    f.add(A, 'v3.6.0', ['s@3.6.0.tgz', 'x.md'])
    f.add(A, 'v3.5.9', ['s@3.5.9.tgz'])
    f.add(A, 'catalog', ['s@3.6.0.tgz'], [('s@3.6.0.tgz', U % (A, 'catalog', 's@3.6.0.tgz'))])
    f.add(A, 'tools', ['t@1.tgz', 't@2.tgz'], [('t@2.tgz', 't@2.tgz')])
    for t in ('id7', 'id8', 'nav'):
        f.add(B, t, ['a@1.tgz', 'a@2.tgz', 'a.png'], [('a@2.tgz', U % (B, t, 'a@2.tgz'))])
    f.add(B, 'nav-dev', ['a@1.tgz', 'catalog.json'])
    f.add(B, 'catalog', ['a.png'], [('a@2.tgz', U % (B, 'id7', 'a@2.tgz')), ('s', U % (A, 'catalog', 's%403.6.0.tgz'))])
    return f


def public(f, repo):
    return sorted(r['tag_name'] + '/' + a['name'] for r in f.rel[repo] if not r['draft'] for a in r['assets'])


def stops(f, repo, word):
    before = copy.deepcopy(f.rel)
    try:
        H.main(repo, True, f, 0, lambda s: None)
    except RuntimeError as e:
        assert word in str(e), e
        return before
    raise AssertionError('did not stop: ' + word)


quiet = lambda s: None
f = world(); H.main(A, False, f, 0, quiet); H.main(B, False, f, 0, quiet)
assert not f.log, 'a preview changes nothing'
total = sum(len(r['assets']) for x in f.rel.values() for r in x)
H.main(A, True, f, 0, quiet); H.main(B, True, f, 0, quiet)
assert public(f, A) == ['catalog/catalog.json', 'catalog/s@3.6.0.tgz', 'tools/catalog.json', 'tools/t@2.tgz', 'v3.6.0/s@3.6.0.tgz', 'v3.6.0/x.md'], public(f, A)
assert public(f, B) == ['catalog/a.png', 'catalog/catalog.json'] + [t + '/' + n for t in ('id7', 'id8', 'nav') for n in ('a.png', 'a@2.tgz', 'catalog.json')], public(f, B)
assert sum(len(r['assets']) for x in f.rel.values() for r in x) == total + 2, 'every old file is still there, in a draft (and the two lists of tags)'
assert [t['name'] for t in f.tags[A]] == ['v3.6.0', 'catalog', 'tools'] and 'nav-dev' not in [t['name'] for t in f.tags[B]]
n = len(f.log); H.main(A, True, f, 0, quiet); H.main(B, True, f, 0, quiet); assert len(f.log) == n, 'a second run has nothing to do'

f = world(); f.rel[B][1]['draft'] = True; stops(f, B, '404'); assert not f.log, 'an update list that cannot be read'
f = world(); f.rel[A][3]['assets'].pop(0); stops(f, A, 'not there'); assert not f.log
f = world(); f.bad_upload = True; b = stops(f, B, 'not right'); assert not [x for x in f.log if x[0] == 'DELETE'], 'a bad copy: nothing deleted'
f = world(); stops(f, 'someone/else', 'not a repository')
print('ok   old versions are hidden, what the cars read stays, nothing is lost')
