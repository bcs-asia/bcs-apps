"""BCS: ytfetch's subs job - which track is picked for a language, and json3 to cues. python3 -I test/test_subs.py"""
import importlib.util
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('ytfetch', os.path.join(HERE, '..', 'ytfetch.py'))
yf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(yf)


def j3(u):
    return [{'ext': 'vtt', 'url': 'v'}, {'ext': 'json3', 'url': u}]


class Pick(unittest.TestCase):
    info = {'subtitles': {'zh-Hans': j3('zh'), 'en': j3('en')}, 'automatic_captions': {'ms-orig': j3('msauto')}}

    def test_own_track_in_the_language(self):
        self.assertEqual(yf.pick_subs(self.info, 'zh-CN'), ('zh-Hans', 'manual', 'zh'))
        self.assertEqual(yf.pick_subs(self.info, 'en'), ('en', 'manual', 'en'))

    def test_auto_captions_of_the_videos_language(self):
        self.assertEqual(yf.pick_subs(self.info, 'ms'), ('ms', 'auto', 'msauto'))
        self.assertEqual(yf.pick_subs(self.info, 'ko'), ('ms', 'auto', 'msauto'))

    def test_none(self):
        self.assertIsNone(yf.pick_subs({}, 'en'))
        self.assertIsNone(yf.pick_subs({'subtitles': {'en': [{'ext': 'vtt', 'url': 'v'}]}}, 'en'))

    def test_any_own_track_last(self):
        self.assertEqual(yf.pick_subs({'subtitles': {'de': j3('de')}}, 'fr'), ('de', 'manual', 'de'))


class Cues(unittest.TestCase):
    def test_events_with_text_only(self):
        d = {'events': [{'tStartMs': 0, 'dDurationMs': 1000, 'segs': [{'utf8': 'Hello '}, {'utf8': 'world'}]},
                        {'tStartMs': 500, 'segs': [{'utf8': '\n'}]}, {'tStartMs': 2000, 'dDurationMs': 500},
                        {'tStartMs': 3000, 'dDurationMs': 900, 'segs': [{'utf8': '夜市'}]}, 'junk', {'tStartMs': 'x', 'segs': [{'utf8': 'a'}]}]}
        self.assertEqual(yf.json3_cues(d), [[0, 1000, 'Hello world'], [3000, 3900, '夜市']])

    def test_caps(self):
        d = {'events': [{'tStartMs': i, 'dDurationMs': 1, 'segs': [{'utf8': 'x' * 500}]} for i in range(yf.CUES_MAX + 5)]}
        c = yf.json3_cues(d)
        self.assertEqual(len(c), yf.CUES_MAX)
        self.assertEqual(len(c[0][2]), yf.CUE_CHARS)


if __name__ == '__main__':
    unittest.main()
