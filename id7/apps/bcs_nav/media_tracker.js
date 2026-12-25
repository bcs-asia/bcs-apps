'use strict';
/**
 * BCS NAV 1.8.0: Cockpit+'s (Hyperionism/idrive7-cockpit-plus, GPL-3.0), changed: a cover is decoded only while it is
 * wanted (setWantCover: the media page is up), thumbnails are 372 px, 2 are kept. 1.8.1: a cover's pieces count in any
 * order and a re-read never throws away those that came; coverWhy says why there is no picture.
 * 1.8.27: a song named only in the main menu (the player's lines artist and album: CarPlay's Spotify) is shown, not its
 * album; the album's picture is kept between its songs; tick() asks again for what the car's messages missed.
 *
 * 1.8.29: the picture is asked again of the playing player too (Android Auto); coverTrace() for the logs.
 *
 * 1.8.39: Android Auto's player is watched right after CarPlay's: the 10 watched were filled by the many Bluetooth and
 * USB ones before it. No player known to play: Android Auto's and CarPlay's are asked. The media menu's "none" does not
 * take away the picture that the playing player itself names.
 *
 * media_tracker.js - Live head-unit media metadata, playback position, full-color album art
 * (`HmiMediaState` + `MediaPlayer`), and left-stalk BC button page cycling (`KombiIF` + `Light`).
 *
 * Strict Node 8.16.2 (ES2017): no optional chaining, no ??, no native image codecs.
 */

const fs = require('fs');
const { decodeCoverThumb, imageSize, MAX_BYTES } = require('./image_decode');
/* hud_nav_renderer.js's */
function foldAscii(s) {
    let t = String(s || '')
        .replace(/[\u0000-\u001f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff\x7f]/g, '')
        .replace(/[\s\u00a0\u2000-\u200a\u202f\u205f\u3000]+/g, ' ');
    try { t = t.normalize('NFD'); } catch (e) { /* ignore */ }
    const lig = { '\u00df': 'ss', '\u1e9e': 'SS', '\u00e6': 'ae', '\u00c6': 'AE', '\u00f8': 'o', '\u00d8': 'O', '\u0153': 'oe', '\u0152': 'OE', '\u0142': 'l', '\u0141': 'L', '\u0111': 'd', '\u0110': 'D', '\u0131': 'i' };
    t = t.replace(/[\u0300-\u036f]/g, '')
        .replace(/[\u2013\u2014]/g, '-')
        .replace(/\u2026/g, '...')
        .replace(/[^\x20-\x7e]/g, (ch) => lig[ch] || '');
    return t.replace(/\s+/g, ' ').trim();
}

const COVER_SIDE = 372;
const META_KEYS = { 3: 'TITLE', 5: 'ARTIST', 7: 'ALBUM', 9: 'ALBUM_ARTIST', 16: 'COVER_FILE', 17: 'COVER_FILE', 18: 'COVER_ART', 32: 'PERFORMER', 40: 'EPISODE', 47: 'SERIES' };
const ITEM_TYPES = { 0: 'UNDEFINED', 1: 'ARTIST', 2: 'ALBUM', 3: 'TITLE', ARTIST: 'ARTIST', ALBUM: 'ALBUM', TITLE: 'TITLE', TRACK: 'TITLE', SONG: 'TITLE', UNDEFINED: 'UNDEFINED' };
const PAGES = ['media', 'trip', 'tpms', 'off'];
const BOLD_OPTS = { font: 'bold' };

function isObj(v) { return Boolean(v && typeof v === 'object' && !Array.isArray(v)); }

function normId(v) {
    if (v === undefined || v === null) return '';
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return String(v);
    if (typeof v === 'object') {
        if (typeof v.value === 'number' || typeof v.value === 'string') return String(v.value);
        if (v.high !== undefined || v.low !== undefined) return String(v.high || 0) + ':' + String(v.low || 0);
        try { return JSON.stringify(v); } catch (e) { return ''; }
    }
    return String(v);
}

function sourceLabelForInstance(inst) {
    const s = String(inst || '');
    if (/carplay/i.test(s)) return 'CarPlay';
    if (/androidauto|android|aap|projected/i.test(s)) return 'Android Auto';
    if (/bt|bluetooth|a2dp/i.test(s)) return 'Bluetooth';
    if (/usb|ipod|mtp/i.test(s)) return 'USB';
    if (/music|internal|hdd/i.test(s)) return 'Music';
    if (/online/i.test(s)) return 'Online';
    return 'Media';
}

function discoverMediaPlayerInstances(signalsApi) {
    const list = [];
    if (signalsApi && typeof signalsApi.loadConfig === 'function') {
        try {
            const cfg = signalsApi.loadConfig('de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer');
            const ins = cfg && cfg.instances;
            let raw = [];
            if (Array.isArray(ins)) {
                raw = ins.map((x) => (x && typeof x === 'object' ? (x.name || x.instance || x.id) : x));
            } else if (ins && typeof ins === 'object') {
                raw = Object.keys(ins);
            } else if (typeof ins === 'string' && ins !== '*') {
                raw = [ins];
            }
            for (let i = 0; i < raw.length; i++) {
                const name = typeof raw[i] === 'string' || typeof raw[i] === 'number' ? String(raw[i]).trim() : '';
                if (!name || name === '*') continue;
                if (/overlay|chime|speech|tts|nav/i.test(name)) continue;
                if (list.indexOf(name) < 0) list.push(name);
            }
        } catch (e) { /* fallback below */ }
    }
    if (!list.length) return ['CarPlayMedia'];
    const rank = (x) => {
        if (/carplay/i.test(x)) return 0;
        if (/androidauto|android|aap|projected/i.test(x)) return 1;   // (before Bluetooth and USB: up to 26 of each)
        // the first Bluetooth and USB slots, then the car's own, then the other slots
        const spare = /^ExternalDevice.*[C-Z]$/.test(x) ? 4 : 0;
        if (/bt|bluetooth|a2dp/i.test(x)) return 2 + spare;
        if (/usb|ipod|mtp/i.test(x)) return 3 + spare;
        if (/music|internal|hdd/i.test(x)) return 4;
        return 5;
    };
    // (by name where the rank is the same: Node 8 sorts longer lists in no fixed order)
    list.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
    return list.slice(0, 10);
}

function fnv1aHex(buf) {
    if (!buf || !buf.length) return 'empty';
    let h = 2166136261;
    for (let i = 0; i < buf.length; i++) {
        h ^= buf[i];
        h = Math.imul(h, 16777619) >>> 0;
    }
    return 'b:' + buf.length + ':' + h.toString(16);
}

function hasImageMagic(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 16) return false;
    if (buf[0] === 0xff && buf[1] === 0xd8) return true;
    if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
    return false;
}

function isRenderableMediaCp(cp) {
    if (cp >= 0x20 && cp <= 0x7e) return true;
    if (cp === 0x00b0 || cp === 0x00b7 || cp === 0x2014 || cp === 0x2022 || cp === 0x2026) return true;
    if (cp >= 0x3000 && cp <= 0x30ff) return true; // CJK symbols, Hiragana, Katakana
    if (cp >= 0x31f0 && cp <= 0x31ff) return true; // Katakana phonetic extensions
    if (cp >= 0x3400 && cp <= 0x4dbf) return true; // CJK Extension A
    if (cp >= 0x4e00 && cp <= 0x9fff) return true; // CJK Unified Ideographs
    if (cp >= 0xf900 && cp <= 0xfaff) return true; // CJK Compatibility Ideographs
    if (cp >= 0xff00 && cp <= 0xffef) return true; // Halfwidth/Fullwidth forms
    if (cp >= 0xac00 && cp <= 0xd7af) return true; // Hangul syllables
    // BCS NAV: the other scripts the turn card's font packs draw
    if (cp >= 0x0370 && cp <= 0x058f) return true; // Greek, Cyrillic, Armenian
    if (cp >= 0x0590 && cp <= 0x06ff) return true; // Hebrew, Arabic
    if (cp >= 0x0e00 && cp <= 0x0e7f) return true; // Thai
    if (cp >= 0x10a0 && cp <= 0x10ff) return true; // Georgian
    return false;
}

function isCjkBreakCp(cp) {
    return (cp >= 0x2e80 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xffef) || (cp >= 0xac00 && cp <= 0xd7af);
}

function cleanMediaText(raw, maxLen) {
    if (typeof raw !== 'string') return '';
    const rawTrim = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!rawTrim) return '';
    // Map common punctuation & Latin diacritics while keeping CJK / Japanese / Korean intact
    let mapped = rawTrim
        .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
        .replace(/[\u201C\u201D\u201E]/g, '"')
        .replace(/[\u2012\u2013\u2014\u2212]/g, '-')
        .replace(/\u2026/g, '...')
        .replace(/[\u00A0\u3000]/g, ' ')
        .replace(/\u00DF/g, 'ss')
        .replace(/\u00C6/g, 'AE')
        .replace(/\u00E6/g, 'ae')
        .replace(/\u00D8/g, 'O')
        .replace(/\u00F8/g, 'o')
        .replace(/\u0141/g, 'L')
        .replace(/\u0142/g, 'l')
        .replace(/\uFF08/g, '(')
        .replace(/\uFF09/g, ')')
        .replace(/\uFF01/g, '!')
        .replace(/\uFF1F/g, '?')
        .replace(/\uFF1A/g, ':')
        .replace(/\uFF5E/g, '~');
    if (typeof mapped.normalize === 'function') {
        // Strip Latin combining diacritics (U+0300..U+036F) then re-compose NFC so Japanese
        // dakuten/handakuten (e.g. 'で', 'が', 'ぱ') and Korean Hangul stay intact!
        mapped = mapped.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
    }
    let kept = '';
    for (const ch of mapped) {
        const cp = ch.codePointAt(0);
        if (isRenderableMediaCp(cp)) {
            kept += ch;
        } else if (cp > 0x7e && cp < 0x0250) {
            // Remaining Latin-extended glyph: run through ASCII folder if transliterable
            const asc = foldAscii(ch);
            if (asc) kept += asc;
        }
    }
    kept = kept.replace(/\s+/g, ' ').trim();
    if (!kept) return rawTrim.length > 0 ? '[Track]' : '';
    const lim = maxLen || 160;
    return kept.length > lim ? (kept.slice(0, lim - 3).trim() + '...') : kept;
}

function extractMetaValue(v, depth) {
    if (typeof v === 'string') return v.replace(/\0/g, '').trim();
    if (!isObj(v) || depth > 3) return '';
    if (typeof v.stringValue === 'string') return v.stringValue.replace(/\0/g, '').trim();
    const keys = Object.keys(v);
    for (let i = 0; i < keys.length; i++) {
        const s = extractMetaValue(v[keys[i]], depth + 1);
        if (s) return s;
    }
    return '';
}

function isNoSourcePlaceholder(s) {
    if (!s || typeof s !== 'string') return false;
    return /^(no active entertainment source|no entertainment source|no media( playing| source)?|no device connected|no source|entertainment|无启动的娱乐源|无可用娱乐源|未连接设备|未播放媒体|無啟動的娛樂源|無可用娛樂源)$/i.test(s.trim());
}

function parseMediaPlayerMetadata(meta) {
    const list = Array.isArray(meta) ? meta : (isObj(meta) && Array.isArray(meta.metadata) ? meta.metadata : null);
    if (list) {
        const map = {};
        let coverFile = '';
        let coverBytes = null;
        for (let i = 0; i < list.length; i++) {
            const e = list[i];
            if (!isObj(e) || e.key === undefined) continue;
            let k = e.key;
            if (isObj(k)) k = k.name !== undefined ? k.name : k.value;
            k = typeof k === 'number' ? META_KEYS[k] : String(k).toUpperCase();
            if (k && /COVER|ARTWORK|THUMB|IMAGE/i.test(k)) {
                const rawBytes = toBytesBuffer(e.value) ||
                    (isObj(e.value) ? toBytesBuffer(e.value.byteBufferValue || e.value.binaryValue || e.value.bytes || e.value.data) : null);
                if (rawBytes && hasImageMagic(rawBytes) && !coverBytes) coverBytes = rawBytes;
                const valStr = extractMetaValue(e.value, 0);
                if (valStr && !coverFile) coverFile = valStr.replace(/\0/g, '').trim();
                continue;
            }
            const val = extractMetaValue(e.value, 0);
            if (k && val && !map[k]) map[k] = val;
        }
        const title = cleanMediaText(map.TITLE || map.EPISODE || '', 160);
        const artist = cleanMediaText(map.ARTIST || map.SERIES || map.ALBUM_ARTIST || map.PERFORMER || '', 80);
        const album = cleanMediaText(map.ALBUM || '', 80);
        if (!title && !artist) return null;
        if (!artist && isNoSourcePlaceholder(title)) return null;
        return { title: title || artist, artist: title ? artist : album, album, coverFile, coverBytes, explicitTitle: Boolean(title) };
    }
    if (!isObj(meta)) return null;
    const t = cleanMediaText(meta.title || meta.track || meta.episode || '', 160);
    const a = cleanMediaText(meta.artist || meta.series || meta.performer || '', 80);
    if (!t && !a) return null;
    if (!a && isNoSourcePlaceholder(t)) return null;
    return { title: t || a, artist: t ? a : '', album: cleanMediaText(meta.album || '', 80), coverFile: '', coverBytes: null, explicitTitle: Boolean(t) };
}

function parseHmiPlayerMetadata(v) {
    if (!isObj(v)) return null;
    const rawLine = (s) => (typeof s === 'string' ? s.replace(/[\0\r]+/g, '').trim() : '');
    const l1 = rawLine(v.firstLineText);
    const l2 = rawLine(v.secondLineText);
    const l3Raw = typeof v.threeRowText === 'string' ? v.threeRowText.replace(/\0/g, '').trim() : '';
    const t1 = ITEM_TYPES[v.firstLineType] || '';
    const t2 = ITEM_TYPES[v.secondLineType] || '';
    const uiType = v.uiType;
    const isThreeRow = uiType === 2 || uiType === 'THREE_ROWS_TEXT' || l3Raw.length > 0;
    const trackId = typeof v.trackId === 'number' && isFinite(v.trackId) ? v.trackId : null;
    const l3Parts = l3Raw ? l3Raw.split(/\n+/).map((s) => s.trim()).filter(Boolean) : [];
    const shape = (t1 || String(v.firstLineType !== undefined ? v.firstLineType : '?')) + '/' +
        (t2 || String(v.secondLineType !== undefined ? v.secondLineType : '?')) +
        (l3Raw ? ('/3R(' + l3Parts.length + ')') : '');

    if ((!l1 || isNoSourcePlaceholder(l1)) && (!l2 || isNoSourcePlaceholder(l2)) && (!l3Parts.length || l3Parts.every(isNoSourcePlaceholder))) {
        return { empty: true, trackId, shape };
    }

    // Extract any unique line inside threeRowText (Podcast sends Show/Date in l1/l2 + Episode in l3;
    // Android Auto / BT often sends Title/Artist in l1/l2 + Album in l3).
    const l3Unique = [];
    for (let i = 0; i < l3Parts.length; i++) {
        const s = l3Parts[i];
        if (s !== l1 && s !== l2 && l3Unique.indexOf(s) < 0) l3Unique.push(s);
    }

    const l1l2AreMetaOnly = (t1 === 'ARTIST' && t2 === 'ALBUM') ||
        (t1 === 'ALBUM' && t2 === 'ARTIST') ||
        (t1 === 'ARTIST' && !l2) ||
        (t1 === 'ALBUM' && !l2);

    let rawTitle = '';
    let explicitTitle = false;
    if (t1 === 'TITLE' && l1) {
        rawTitle = l1;
        explicitTitle = true;
    } else if (t2 === 'TITLE' && l2) {
        rawTitle = l2;
        explicitTitle = true;
    } else if (l1l2AreMetaOnly && l3Unique.length > 0) {
        rawTitle = l3Unique[0];
        explicitTitle = true;
    } else if (l1 && t1 !== 'ARTIST' && t1 !== 'ALBUM') {
        rawTitle = l1;
        explicitTitle = Boolean(l3Unique.length > 0);
    } else if (l3Unique.length > 0) {
        rawTitle = l3Unique[0];
        explicitTitle = true;
    } else if (isThreeRow && l3Parts.length > 0) {
        rawTitle = l3Parts[l3Parts.length - 1];
        explicitTitle = Boolean(rawTitle);
    } else {
        rawTitle = l1 || l2 || '';
        explicitTitle = false;
    }

    // Choose artist / show name (never concatenate album/date onto artist like "Artist - Album")
    let rawArtist = '';
    if (t1 === 'ARTIST' && l1 && l1 !== rawTitle) rawArtist = l1;
    else if (t2 === 'ARTIST' && l2 && l2 !== rawTitle) rawArtist = l2;
    else if (l1 && l1 !== rawTitle && t1 !== 'ALBUM') rawArtist = l1;
    else if (l2 && l2 !== rawTitle && t2 !== 'ALBUM') rawArtist = l2;
    else if (l1 && l1 !== rawTitle) rawArtist = l1;
    else if (l2 && l2 !== rawTitle) rawArtist = l2;

    let rawAlbum = (t1 === 'ALBUM' && l1) ? l1 : ((t2 === 'ALBUM' && l2) ? l2 : '');
    if (!rawAlbum && l3Unique.length > 0) {
        for (let i = 0; i < l3Unique.length; i++) {
            const cand = l3Unique[i];
            if (cand && cand !== rawTitle && cand !== rawArtist && !isNoSourcePlaceholder(cand)) {
                rawAlbum = cand;
                break;
            }
        }
    }
    // BCS NAV 1.8.27: only the artist and the album, in either order (CarPlay's Spotify sends ALBUM/ARTIST): the song's
    // title is not in these lines. Until 1.8.26 the album came out as the title ("Ruby / JENNIE" while ZEN played), and
    // as the album stays the same for its songs, a new song was never seen. The title is the main menu's (snapshot()).
    const metaOnly = l1l2AreMetaOnly && l3Unique.length === 0;
    if (metaOnly) {
        const ar = cleanMediaText(t1 === 'ARTIST' ? l1 : (t2 === 'ARTIST' ? l2 : ''), 80);
        const al = cleanMediaText(t1 === 'ALBUM' ? l1 : (t2 === 'ALBUM' ? l2 : ''), 80);
        if (!ar && !al) return { empty: true, trackId, shape };
        return { empty: false, title: ar || al, artist: ar, album: al, explicitTitle: false, metaOnly: true, firstType: t1, secondType: t2, trackId, shape };
    }
    const title = cleanMediaText(rawTitle, 160);
    const artist = cleanMediaText(rawArtist, 80);
    const album = cleanMediaText(rawAlbum, 80);

    if (!title && !artist) return { empty: true, trackId, shape };
    return {
        empty: false,
        title: title || artist,
        artist: title ? artist : album,
        album,
        explicitTitle,
        firstType: t1,
        secondType: t2,
        trackId,
        shape,
    };
}

/**
 * Resize long titles (Latin & CJK) down across `sizes` until `minSize`; if still wider than `maxW`,
 * split cleanly between words (Latin) or characters (CJK) and paginate across segments over time.
 */
function paginateTitle(cv, title, maxW, sizes, minSize, elapsedMs) {
    const szList = Array.isArray(sizes) && sizes.length ? sizes : [30, 27, 24, 22];
    const minSz = minSize || szList[szList.length - 1] || 22;
    const clean = cleanMediaText(String(title || ''), 220);
    if (!clean) return { text: '', size: szList[0], page: 0, pages: 1 };

    for (let i = 0; i < szList.length; i++) {
        const sz = szList[i];
        if (cv.textWidth(clean, sz, BOLD_OPTS) <= maxW) {
            return { text: clean, size: sz, page: 0, pages: 1 };
        }
    }

    // Tokenize into words (Latin runs) & single characters (CJK) so CJK wraps without inserting extra spaces
    const tokens = [];
    let curWord = '';
    let pendingSpace = false;
    for (const ch of clean) {
        if (/\s/.test(ch)) {
            if (curWord) {
                tokens.push({ str: curWord, spaceBefore: pendingSpace });
                curWord = '';
                pendingSpace = false;
            }
            if (tokens.length > 0) pendingSpace = true;
            continue;
        }
        const cp = ch.codePointAt(0);
        if (isCjkBreakCp(cp)) {
            if (curWord) {
                tokens.push({ str: curWord, spaceBefore: pendingSpace });
                curWord = '';
                pendingSpace = false;
            }
            tokens.push({ str: ch, spaceBefore: pendingSpace });
            pendingSpace = false;
        } else {
            curWord += ch;
        }
    }
    if (curWord) tokens.push({ str: curWord, spaceBefore: pendingSpace });

    const segs = [];
    const contW = cv.textWidth('..', minSz, BOLD_OPTS);
    let idx = 0;

    while (idx < tokens.length && segs.length < 6) {
        const firstTok = tokens[idx++];
        let line = firstTok.str;
        if (cv.textWidth(line, minSz, BOLD_OPTS) > maxW - contW && line.length > 3) {
            // Very long single non-CJK token without spaces: slice cleanly to fit
            let part = line;
            while (part.length > 3 && cv.textWidth(part + '..', minSz, BOLD_OPTS) > maxW) {
                part = part.slice(0, -1);
            }
            const rest = line.slice(part.length);
            if (rest) tokens.splice(idx, 0, { str: rest, spaceBefore: false });
            segs.push({ text: part, truncated: idx < tokens.length });
            continue;
        }
        while (idx < tokens.length) {
            const nxt = tokens[idx];
            const cand = line + (nxt.spaceBefore ? ' ' : '') + nxt.str;
            const isFinal = (idx === tokens.length - 1);
            const limitW = isFinal ? maxW : (maxW - contW);
            if (cv.textWidth(cand, minSz, BOLD_OPTS) <= limitW) {
                line = cand;
                idx++;
            } else {
                break;
            }
        }
        segs.push({ text: line, truncated: idx < tokens.length });
    }

    if (segs.length <= 1) {
        return { text: (segs[0] && segs[0].text) || clean, size: minSz, page: 0, pages: 1 };
    }

    const formatted = [];
    for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        formatted.push(s.truncated ? (s.text + (i === segs.length - 1 && segs.length === 6 ? '...' : '..')) : s.text);
    }

    const FIRST_HOLD_MS = 3500;
    const NEXT_HOLD_MS = 2800;
    const totalCycle = FIRST_HOLD_MS + (formatted.length - 1) * NEXT_HOLD_MS;
    const tIn = Math.max(0, typeof elapsedMs === 'number' && isFinite(elapsedMs) ? elapsedMs : 0) % totalCycle;
    const page = tIn < FIRST_HOLD_MS ? 0 : (1 + Math.floor((tIn - FIRST_HOLD_MS) / NEXT_HOLD_MS));
    const safePage = Math.max(0, Math.min(formatted.length - 1, page));
    return { text: formatted[safePage], size: minSz, page: safePage, pages: formatted.length };
}

/**
 * Smooth back-and-forth horizontal marquee for long titles and lyrics:
 * fits cleanly inside `maxW` across `sizes` if possible; otherwise slides smoothly
 * from start -> end -> start with ease-in-out pauses at both ends.
 */
function computeTitleMarquee(cv, title, maxW, sizes, minSize, elapsedMs) {
    const szList = Array.isArray(sizes) && sizes.length ? sizes : [38, 35, 32];
    const minSz = minSize || szList[szList.length - 1] || 32;
    const clean = cleanMediaText(String(title || ''), 220);
    if (!clean) return { text: '', size: szList[0], scrolling: false, offsetPx: 0, overflow: 0, textW: 0 };

    for (let i = 0; i < szList.length; i++) {
        const sz = szList[i];
        const w = cv.textWidth(clean, sz, BOLD_OPTS);
        if (w <= maxW) {
            return { text: clean, size: sz, scrolling: false, offsetPx: 0, overflow: 0, textW: w };
        }
    }

    const textW = cv.textWidth(clean, minSz, BOLD_OPTS);
    const overflow = Math.max(0, Math.ceil(textW - maxW));
    if (overflow <= 2) {
        return { text: clean, size: minSz, scrolling: false, offsetPx: 0, overflow: 0, textW };
    }

    const START_HOLD_MS = 750;
    const END_HOLD_MS = 950;
    const fwdMs = Math.max(900, Math.round((overflow / 75) * 1000));
    const backMs = Math.max(700, Math.round((overflow / 95) * 1000));
    const totalCycle = START_HOLD_MS + fwdMs + END_HOLD_MS + backMs;
    const tIn = Math.max(0, typeof elapsedMs === 'number' && isFinite(elapsedMs) ? elapsedMs : 0) % totalCycle;

    let rawOff = 0;
    if (tIn < START_HOLD_MS) {
        rawOff = 0;
    } else if (tIn < START_HOLD_MS + fwdMs) {
        const p = (tIn - START_HOLD_MS) / fwdMs;
        rawOff = overflow * (0.5 - 0.5 * Math.cos(Math.PI * p));
    } else if (tIn < START_HOLD_MS + fwdMs + END_HOLD_MS) {
        rawOff = overflow;
    } else {
        const p = (tIn - START_HOLD_MS - fwdMs - END_HOLD_MS) / backMs;
        rawOff = overflow * (0.5 + 0.5 * Math.cos(Math.PI * p));
    }
    const offsetPx = Math.max(0, Math.min(overflow, Math.round(rawOff)));
    return { text: clean, size: minSz, scrolling: true, offsetPx, overflow, textW };
}

function parseTimeStruct(v) {
    if (!isObj(v)) return null;
    if (v.hasProgress === false) return null;
    const e = Number(v.elapsed);
    const t = Number(v.total);
    if (!isFinite(e) || !isFinite(t) || !(t > 0) || e < 0) return null;
    if (t >= 0xFFFFFFF0 || e >= 0xFFFFFFF0) return null;
    const scale = (t > 21600 || e > 21600) ? 1000 : 1;
    const totalSec = t / scale;
    const elapsedSec = e / scale;
    if (totalSec <= 0 || totalSec > 6 * 3600 || elapsedSec > totalSec + 2) return null;
    return {
        elapsedSec: Math.min(totalSec, Math.max(0, elapsedSec)),
        totalSec,
    };
}

function toBytesBuffer(raw) {
    if (!raw) return null;
    if (Buffer.isBuffer(raw)) return raw;
    if (raw instanceof Uint8Array) return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
    if (typeof ArrayBuffer !== 'undefined') {
        if (ArrayBuffer.isView(raw)) return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
        if (raw instanceof ArrayBuffer) return Buffer.from(raw);
    }
    if (Array.isArray(raw) && raw.length > 0) return Buffer.from(raw);
    if (typeof raw === 'string' && raw.length > 64) {
        const s = raw.trim();
        if (/^(?:\/9j\/|iVBOR)/.test(s)) {
            try { return Buffer.from(s, 'base64'); } catch (e) { return null; }
        }
        return null;
    }
    if (isObj(raw)) {
        if (raw.type === 'Buffer' && Array.isArray(raw.data) && raw.data.length > 0) return Buffer.from(raw.data);
        const nested = raw.data || raw.bytes || raw.byteBufferValue || raw.binaryValue;
        if (nested && nested !== raw) return toBytesBuffer(nested);
    }
    return null;
}

let cachedDemoCover = null;
function getDemoCover() {
    if (cachedDemoCover) return cachedDemoCover;
    const n = COVER_SIDE;
    const d = Buffer.allocUnsafe(n * n * 4);
    for (let y = 0; y < n; y++) {
        const fy = y / (n - 1);
        for (let x = 0; x < n; x++) {
            const fx = x / (n - 1);
            const dx = fx - 0.5, dy = fy - 0.44;
            const dist = Math.sqrt(dx * dx + dy * dy);
            let r = Math.round(18 + 42 * (1 - fy) + 60 * fx);
            let g = Math.round(52 + 115 * (1 - dist * 1.4));
            let b = Math.round(118 + 125 * (1 - fy * 0.6));
            if (dist < 0.23) {
                r = 235; g = 188; b = 96;
            } else if (fy > 0.68 && ((y % 5) === 0)) {
                r = Math.round(r * 0.55); g = Math.round(g * 0.7); b = Math.min(255, Math.round(b * 1.15));
            }
            const o = (y * n + x) * 4;
            d[o] = Math.max(0, Math.min(255, r));
            d[o + 1] = Math.max(0, Math.min(255, g));
            d[o + 2] = Math.max(0, Math.min(255, b));
            d[o + 3] = 255;
        }
    }
    cachedDemoCover = { w: n, h: n, d, accent: [56, 178, 246], id: 'demo' };
    return cachedDemoCover;
}

class MediaTracker {
    constructor(opts) {
        const o = opts || {};
        this.hmiMeta = null;
        this._hmiMetaAt = 0;
        this.hmiMainThird = '';
        this.hmiMain = null;
        this._hmiMainAt = 0;
        this.mpMeta = null;
        this.mpPlaying = false;
        this.mpUpdatedAt = 0;
        this._mpInstances = Object.create(null);
        this._mpSubs = [];
        this._activeMpInst = '';
        this.time = null; // { elapsedSec, totalSec, atMs }
        this.playing = false;
        this.source = '';
        this.trackKey = '';
        this.trackSinceMs = 0;
        this.titleKey = '';
        this.titleSinceMs = 0;
        this._lastHmiProg = null;
        this._hmiProgAdvAt = 0;
        this._hmiProgAdvCount = 0;
        this._mpTimeAdvCount = 0;
        this._hmiProgStallSince = 0;
        this.cover = null; // { w, h, d, accent, id }
        this.coverRev = 0;
        this.coverCache = []; // [{ key, cover }] (keyed strictly by image byte FNV-1a hash!)
        this._coverUpdatedAt = 0;
        this._coverClearAt = 0;
        this._coverPending = true;
        this._lastTrackChangeAt = 0;
        this._lastEmptyCoverAt = 0;
        this._hmiEmptySince = 0;
        this._hmiEmptyTimer = null;
        this._everActive = false;
        this._chunkState = null; // { id, totalSize, buf, got: [[from, to]] }
        this.coverWhy = 'nothing from the car yet';   // BCS NAV 1.8.1: 'ok' or why there is no picture
        this._decodeTimer = null;
        this._coverRefetchTimer = null;
        this._coverRefetchTimer2 = null;
        this._coverRefetchTimer3 = null;
        this._coverFileRetryTimer = null;
        this._hmiEmptyRefetchTimer = null;
        this._decodeSeq = 0;
        this._coverFileSeq = 0;
        this._hmiSub = null;
        this._mpSub = null;

        // Right-wing BC page cycling state (checkbox-driven; isolated per-channel stalk tracking)
        this.bcStep = 0;
        this.pageIndex = 0;
        this.bcClicks = 0;
        this.lastBcAt = 0;
        this.lastBcSource = '';
        this.onBcClick = typeof o.onBcClick === 'function' ? o.onBcClick : null;
        this.onMediaChange = typeof o.onMediaChange === 'function' ? o.onMediaChange : null;
        this._kombiSelBase = null;
        this._kombiBcBase = null;
        this._kombiBcSeen = false;
        this._stalkRest = null;
        this._stalkChannels = Object.create(null);
        this._lastTurnSignalAt = 0;
        this.rawStalk = null;
        this.rawKombiSel = null;

        this._subs = [];
        this._stopped = false;
    }

    _notifyMediaChange(reason) {
        if (typeof this.onMediaChange === 'function') {
            try { this.onMediaChange(reason || 'meta'); } catch (e) { /* ignore listener errors */ }
        }
    }

    /* BCS NAV: the media page is up (decode the cover that came meanwhile) or not */
    setWantCover(on) {
        this.wantCover = on;
        const buf = this._lateCover;
        if (!on) return;
        if (buf) {
            this._lateCover = null;
            this._applyCoverBytes('late', buf, false);
        } else if (!this.cover && !this._stopped) {   // 1.8.1: none came: ask once more
            this._queryCoverArtNow();
            if (this.mpMeta && this.mpMeta.coverFile) this._loadCoverFile(this.mpMeta.coverFile, false, this._activeMpInst + '|' + this.mpMeta.title + '|' + this.mpMeta.coverFile);
        }
    }

    /* 1.8.27: the song's title from the main menu's lines, when the player's lines hold only the artist and the album */
    _mainMenuTitle(h) {
        const mm = this.hmiMain;
        const c = [this.hmiMainThird, mm && mm.l3, mm && mm.l1, mm && mm.l2];
        for (let i = 0; i < c.length; i++) {
            const s = c[i];
            if (s && s !== h.artist && s !== h.album && !isNoSourcePlaceholder(s)) return s;
        }
        return '';
    }

    /* 1.8.27: artist and album now ('' unknown): one album's songs share its picture */
    _albumKey() {
        const h = this.hmiMeta, m = this.mpMeta;
        const album = (h && h.album) || (m && m.album) || '';
        const artist = (h && h.artist) || (m && m.artist) || '';
        return album ? artist + '|' + album : '';
    }

    /* 1.8.27: a re-read while the media page is up, for a song change or a picture the car's messages missed. Light:
     * the HMI's two text fields every 8 s; the picture only while there is none, every 4 s, 6 times a song at most. */
    tick(now) {
        const px = this._hmiSub && this._hmiSub.proxy;
        if (this._stopped || !px || typeof px.getValue !== 'function') return;
        if (now - (this._tickMetaAt || 0) >= 8000) {
            this._tickMetaAt = now;
            px.getValue('playerMetadata', 2500).then((v) => { if (!this._stopped && v) this.feedHmiMetadata(v, Date.now()); }).catch(() => {});
            px.getValue('mainMenuMetadata', 2500).then((v) => { if (!this._stopped && v) this.feedHmiMainMenuMetadata(v); }).catch(() => {});
        }
        if (!this.cover && !this._lateCover && this.wantCover && (this.hmiMeta || this.mpMeta) &&
            (this._coverAsks || 0) < 6 && now - (this._coverAskAt || 0) >= 4000) {
            this._coverAskAt = now;
            this._coverAsks = (this._coverAsks || 0) + 1;
            this._queryCoverArtNow();
            this._queryPlayerCover();
        }
    }

    /* 1.8.29: the player's own metadata read again (Android Auto may name or bring its picture there, later than the
     * song): only the player that plays, with tick()'s limits. HmiMediaState's "none" does not speak for it. */
    _queryPlayerCover() {
        const act = this._activeMpInst;
        for (let i = 0; i < this._mpSubs.length; i++) {
            const e = this._mpSubs[i], inst = e.inst, mpx = e.sub && e.sub.proxy;
            // 1.8.39: none has said that it plays: the phone's two
            if ((act ? inst !== act : !/carplay|android|aap|projected/i.test(inst)) || !mpx || typeof mpx.getValue !== 'function') continue;
            mpx.getValue('currentItemMetadata', 2500).then((v) => {
                if (!this._stopped && v && !this.cover && !this._lateCover) this.feedMediaPlayerMetadata(v, Date.now(), inst);
            }).catch(() => {});
        }
    }

    /* 1.8.39: the picture shown is the one the playing player itself names now (its file, or its bytes) */
    _playerNamesCover() {
        const a = this._pickActiveMp(), m = a && a.playing === true ? a.meta : null;
        if (!m || !this.cover) return false;
        return m.coverBytes ? fnv1aHex(m.coverBytes) === this.cover.id : !!m.coverFile && this._coverOf === a.inst + '|' + m.title + '|' + m.coverFile;
    }

    /* 1.8.29: for "Send logs": what each player sends (keys and sizes, never a title or a file's name) */
    coverTrace() {
        const seen = this._mpKeys || {}, names = Object.keys(seen);
        return 'the car\'s players: ' + (this._mpAll || '?') + '; players watched: ' + (this._mpSubs.map((e) => e.inst).join(', ') || 'none') + '; playing: ' + (this._activeMpInst || 'none') +
            '; ' + (names.map((n) => n + ' [' + seen[n] + ']').join('; ') || 'no player metadata') +
            '; media menu: ' + (this._hmiCoverSeen || 'nothing') + '; picture file: ' + (this._fileWhy || 'none named');
    }

    _cacheGet(key) {
        for (let i = 0; i < this.coverCache.length; i++) {
            if (this.coverCache[i].key === key) return this.coverCache[i].cover;
        }
        return null;
    }

    _cachePut(key, cover) {
        this.coverCache.unshift({ key, cover });
        if (this.coverCache.length > 2) this.coverCache.length = 2;
    }

    _cancelCoverTimers() {
        if (this._coverRefetchTimer) {
            clearTimeout(this._coverRefetchTimer);
            this._coverRefetchTimer = null;
        }
        if (this._coverRefetchTimer2) {
            clearTimeout(this._coverRefetchTimer2);
            this._coverRefetchTimer2 = null;
        }
        if (this._coverRefetchTimer3) {
            clearTimeout(this._coverRefetchTimer3);
            this._coverRefetchTimer3 = null;
        }
        if (this._coverFileRetryTimer) {
            clearTimeout(this._coverFileRetryTimer);
            this._coverFileRetryTimer = null;
        }
        if (this._hmiEmptyRefetchTimer) {
            clearTimeout(this._hmiEmptyRefetchTimer);
            this._hmiEmptyRefetchTimer = null;
        }
    }

    _getMpSlot(instName) {
        const inst = instName || 'CarPlayMedia';
        let slot = this._mpInstances[inst];
        if (!slot) {
            slot = {
                inst,
                source: sourceLabelForInstance(inst),
                meta: null,
                metaAt: 0,
                time: null,
                timeAt: 0,
                playing: null,
                stateAt: 0,
                updatedAt: 0,
            };
            this._mpInstances[inst] = slot;
        }
        return slot;
    }

    _pickActiveMp() {
        const keys = Object.keys(this._mpInstances);
        let best = null;
        for (let i = 0; i < keys.length; i++) {
            const e = this._mpInstances[keys[i]];
            if (!e) continue;
            if (!e.meta && !e.time && e.playing === null) continue;
            if (e.playing !== true && e.meta && /^(Android Auto|Apple CarPlay)$/i.test(e.meta.title) && !e.meta.artist) continue;
            if (!best) {
                best = e;
                continue;
            }
            const ePlay = e.playing === true ? 1 : 0;
            const bPlay = best.playing === true ? 1 : 0;
            if (ePlay !== bPlay) {
                if (ePlay > bPlay) best = e;
                continue;
            }
            const eHasMeta = e.meta && e.meta.title ? 1 : 0;
            const bHasMeta = best.meta && best.meta.title ? 1 : 0;
            if (eHasMeta !== bHasMeta && !(ePlay && e.time && !best.time)) {
                if (eHasMeta > bHasMeta) best = e;
                continue;
            }
            if (e.updatedAt !== best.updatedAt) {
                if (e.updatedAt > best.updatedAt) best = e;
                continue;
            }
            if (e.inst === 'CarPlayMedia' && best.inst !== 'CarPlayMedia') best = e;
        }
        return best;
    }

    _markTrackChanged() {
        const wallNow = Date.now();
        const coverJustArrived = Boolean(
            this.cover &&
            this._coverUpdatedAt > 0 &&
            (wallNow - this._coverUpdatedAt) <= 1200 &&
            this._coverUpdatedAt >= this._lastTrackChangeAt
        );
        this._lastTrackChangeAt = wallNow;
        this._coverAsks = 0;   // 1.8.27: tick() may ask for this song's picture again
        this._coverPending = !coverJustArrived;
        if (this._coverPending && this.cover && this._lastEmptyCoverAt > 0 &&
            (wallNow - this._lastEmptyCoverAt) <= 1500 &&
            this._coverUpdatedAt < this._lastEmptyCoverAt && !this._coverClearAt) {
            this._coverClearAt = wallNow + 5000;
        }
    }

    _applyCoverBytes(_hintKey, buf, syncDecode) {
        if (!buf || buf.length < 16) return false;
        if (buf.length > MAX_BYTES) { this.coverWhy = 'too big: ' + Math.round(buf.length / 1024) + ' KB'; return false; }
        if (!hasImageMagic(buf)) { this.coverWhy = 'not a JPEG or PNG: ' + buf.slice(0, 8).toString('hex'); return false; }
        // Key by FNV-1a byte hash + length so Int64 coverArtId objects or reused IDs NEVER collide!
        const key = fnv1aHex(buf);
        this._coverAlbum = this._albumKey();   // 1.8.27
        if (_hintKey !== 'late') this._coverOf = '';   // 1.8.39: _loadCoverFile's caller says whose
        this._coverClearAt = 0;
        this._coverPending = false;
        this._lateCover = null;
        this._cancelCoverTimers();
        this._coverUpdatedAt = Date.now();
        const cached = this._cacheGet(key);
        if (cached) {
            const changed = this.cover !== cached;
            this.cover = cached;
            this.coverWhy = 'ok';
            if (changed) {
                this.coverRev++;
                this._notifyMediaChange('cover');
            }
            return true;
        }
        if (!this.wantCover) {   // BCS NAV: kept as it came until the media page shows
            this._lateCover = buf;
            this.coverWhy = 'kept for the media page';
            this._decodeSeq++;
            if (this.cover) { this.cover = null; this.coverRev++; }
            return true;
        }
        const seq = ++this._decodeSeq;
        if (this._decodeTimer) {
            clearTimeout(this._decodeTimer);
            this._decodeTimer = null;
        }
        const runDecode = () => {
            this._decodeTimer = null;
            if (this._stopped || seq !== this._decodeSeq) return false;
            const thumb = decodeCoverThumb(buf, COVER_SIDE);
            if (!thumb) {
                const dim = imageSize(buf);
                this.coverWhy = 'cannot be read: ' + (dim ? dim.kind + ' ' + dim.w + 'x' + dim.h : 'no size') + ', ' + Math.round(buf.length / 1024) + ' KB';
                return false;
            }
            this.coverWhy = 'ok';
            thumb.id = key;
            this._cachePut(key, thumb);
            this.cover = thumb;
            this.coverRev++;
            this._coverClearAt = 0;
            this._coverPending = false;
            this._coverUpdatedAt = Date.now();
            this._notifyMediaChange('cover');
            return true;
        };
        if (syncDecode) return runDecode();
        this._decodeTimer = setTimeout(runDecode, 60);
        if (this._decodeTimer && typeof this._decodeTimer.unref === 'function') this._decodeTimer.unref();
        return true;
    }

    _scheduleCoverRefetch() {
        if (this._stopped) return;
        if (this._coverRefetchTimer) {
            clearTimeout(this._coverRefetchTimer);
            this._coverRefetchTimer = null;
        }
        if (this._coverRefetchTimer2) {
            clearTimeout(this._coverRefetchTimer2);
            this._coverRefetchTimer2 = null;
        }
        if (this._coverRefetchTimer3) {
            clearTimeout(this._coverRefetchTimer3);
            this._coverRefetchTimer3 = null;
        }
        const changedAt = Date.now();
        this._coverRefetchTimer = setTimeout(() => {
            this._coverRefetchTimer = null;
            if (this._stopped) return;
            if ((this._coverPending || !this.cover) && (!this.cover || this._coverUpdatedAt < changedAt)) {
                this._queryCoverArtNow();
            }
        }, 450);
        if (this._coverRefetchTimer && typeof this._coverRefetchTimer.unref === 'function') {
            this._coverRefetchTimer.unref();
        }
        // Second stage for slower Bluetooth AVRCP BIP / USB / Android Auto album-art transfers
        this._coverRefetchTimer2 = setTimeout(() => {
            this._coverRefetchTimer2 = null;
            if (this._stopped) return;
            if ((this._coverPending || !this.cover) && (!this.cover || this._coverUpdatedAt < changedAt)) {
                this._queryCoverArtNow();
            }
        }, 1800);
        if (this._coverRefetchTimer2 && typeof this._coverRefetchTimer2.unref === 'function') {
            this._coverRefetchTimer2.unref();
        }
        // Third stage for slow Bluetooth AVRCP BIP / Android Auto cover deliveries (2-3s)
        this._coverRefetchTimer3 = setTimeout(() => {
            this._coverRefetchTimer3 = null;
            if (this._stopped) return;
            if ((this._coverPending || !this.cover) && (!this.cover || this._coverUpdatedAt < changedAt)) {
                this._queryCoverArtNow();
            }
        }, 3200);
        if (this._coverRefetchTimer3 && typeof this._coverRefetchTimer3.unref === 'function') {
            this._coverRefetchTimer3.unref();
        }
    }

    _queryCoverArtNow() {
        const px = this._hmiSub && this._hmiSub.proxy;
        if (px && typeof px.getValue === 'function') {
            px.getValue('coverArt', 2500).then((v) => {
                if (!this._stopped && v) this.feedHmiCoverArt(v, false, true);
            }).catch(() => {});
        }
    }

    refresh() {
        if (this._stopped) return;
        const px = this._hmiSub && this._hmiSub.proxy;
        if (px && typeof px.getValue === 'function') {
            px.getValue('playerMetadata', 2500).then((v) => {
                if (!this._stopped && v) this.feedHmiMetadata(v, Date.now());
            }).catch(() => {});
            px.getValue('mainMenuMetadata', 2500).then((v) => {
                if (!this._stopped && v) this.feedHmiMainMenuMetadata(v);
            }).catch(() => {});
            px.getValue('coverArt', 2500).then((v) => {
                if (!this._stopped && v) this.feedHmiCoverArt(v, false, true);
            }).catch(() => {});
        }
        const mpList = this._mpSubs.length
            ? this._mpSubs
            : (this._mpSub ? [{ inst: 'CarPlayMedia', sub: this._mpSub }] : []);
        for (let i = 0; i < mpList.length; i++) {
            const entry = mpList[i];
            const mpx = entry && entry.sub && entry.sub.proxy;
            if (!mpx || typeof mpx.getValue !== 'function') continue;
            const inst = entry.inst;
            mpx.getValue('currentItemMetadata', 2500).then((v) => {
                if (!this._stopped && v) this.feedMediaPlayerMetadata(v, Date.now(), inst);
            }).catch(() => {});
            mpx.getValue('currentItemTime', 2500).then((v) => {
                if (!this._stopped && v) this.feedMediaPlayerTime(v, Date.now(), inst);
            }).catch(() => {});
            mpx.getValue('playerState', 2500).then((v) => {
                if (!this._stopped && v !== undefined && v !== null) this.feedMediaPlayerState(v, Date.now(), inst);
            }).catch(() => {});
        }
    }

    _loadCoverFile(rawPath, allowRetry, of) {
        const filePath = typeof rawPath === 'string' ? rawPath.replace(/^file:\/\/(?:localhost)?/i, '').trim() : '';
        if (!filePath || filePath.length > 360 || filePath.indexOf('..') >= 0) return;
        const fseq = ++this._coverFileSeq;
        if (this._coverFileRetryTimer) {
            clearTimeout(this._coverFileRetryTimer);
            this._coverFileRetryTimer = null;
        }
        const onFail = () => {
            if (!allowRetry || this._stopped || fseq !== this._coverFileSeq) return;
            this._scheduleCoverRefetch();
            this._coverFileRetryTimer = setTimeout(() => {
                this._coverFileRetryTimer = null;
                if (!this._stopped && fseq === this._coverFileSeq) {
                    this._loadCoverFile(filePath, false, of);
                }
            }, 700);
            if (this._coverFileRetryTimer && typeof this._coverFileRetryTimer.unref === 'function') {
                this._coverFileRetryTimer.unref();
            }
        };
        const tryReadPath = (candidate, canDecodeFallback) => {
            fs.stat(candidate, (err, st) => {
                if (err || !st || !st.isFile() || st.size <= 0 || st.size > MAX_BYTES || fseq !== this._coverFileSeq || this._stopped) {
                    if (canDecodeFallback && candidate.indexOf('%') >= 0) {
                        let decoded = '';
                        try { decoded = decodeURIComponent(candidate); } catch (e) { decoded = ''; }
                        if (decoded && decoded !== candidate && decoded.indexOf('..') < 0) {
                            tryReadPath(decoded, false);
                            return;
                        }
                    }
                    if (fseq === this._coverFileSeq) this._fileWhy = err ? err.code : st.size + ' bytes';
                    if (fseq === this._coverFileSeq && !this.cover) this.coverWhy = 'file ' + candidate.slice(-60) + ': ' + (err ? err.code : st.size + ' bytes');
                    onFail();
                    return;
                }
                fs.readFile(candidate, (err2, buf) => {
                    if (err2 || !buf || fseq !== this._coverFileSeq || this._stopped) {
                        if (err2 && fseq === this._coverFileSeq) this._fileWhy = err2.code;
                        if (err2 && fseq === this._coverFileSeq && !this.cover) this.coverWhy = 'file ' + candidate.slice(-60) + ': ' + err2.code;
                        onFail();
                        return;
                    }
                    const ok = this._applyCoverBytes('file:' + candidate, buf, true);
                    this._fileWhy = (ok ? 'read, ' : 'refused, ') + buf.length + ' bytes';
                    if (ok) this._coverOf = of || '';   // 1.8.39
                    if (!ok) onFail();
                });
            });
        };
        tryReadPath(filePath, true);
    }

    _clearDisconnectedMedia(now) {
        if (this._hmiEmptyTimer) {
            clearTimeout(this._hmiEmptyTimer);
            this._hmiEmptyTimer = null;
        }
        const emptySince = this._hmiEmptySince || now;
        const keys = Object.keys(this._mpInstances);
        let anyActiveMp = false;
        for (let i = 0; i < keys.length; i++) {
            const slot = this._mpInstances[keys[i]];
            if (!slot) continue;
            if (slot.playing === true || (slot.meta && slot.metaAt > emptySince)) {
                anyActiveMp = true;
            }
        }
        this.hmiMeta = null;
        this._hmiEmptySince = 0;
        if (anyActiveMp) return;

        this.hmiMain = null;
        this.hmiMainThird = '';
        for (let i = 0; i < keys.length; i++) {
            const slot = this._mpInstances[keys[i]];
            if (!slot) continue;
            if (slot.playing !== true) {
                slot.meta = null;
                slot.time = null;
            }
        }
        this.mpMeta = null;
        this.mpPlaying = false;
        this._activeMpInst = '';
        this.time = null;
        this._lastHmiProg = null;
        this._hmiProgAdvCount = 0;
        this._mpTimeAdvCount = 0;
        this._hmiProgStallSince = 0;
        this.playing = false;
        this._coverClearAt = 0;
        this._cancelCoverTimers();
        if (this.cover) {
            this.cover = null;
            this._coverUpdatedAt = 0;
            this.coverRev++;
        }
        this._notifyMediaChange('disconnect');
    }

    feedHmiMainMenuMetadata(v) {
        if (!isObj(v)) return;
        const l1 = typeof v.firstLineText === 'string' ? v.firstLineText.replace(/\0/g, '').trim() : '';
        const l2 = typeof v.secondLineText === 'string' ? v.secondLineText.replace(/\0/g, '').trim() : '';
        const l3 = typeof v.thirdLineText === 'string' ? v.thirdLineText.replace(/\0/g, '').trim() : '';
        const prevThird = this.hmiMainThird;
        const h0 = this.hmiMeta && this.hmiMeta.metaOnly ? this.hmiMeta : null;
        const prevSong = h0 ? this._mainMenuTitle(h0) : '';
        const prevMainSig = this.hmiMain ? (this.hmiMain.l1 + '|' + this.hmiMain.l2 + '|' + this.hmiMain.l3) : '';
        this.hmiMain = (l1 || l2 || l3) ? {
            l1: cleanMediaText(l1, 160),
            l2: cleanMediaText(l2, 80),
            l3: cleanMediaText(l3, 160),
        } : null;
        if (this.hmiMain) this._everActive = true;
        if (l3 && l3 !== l1 && l3 !== l2) {
            this.hmiMainThird = cleanMediaText(l3, 160);
        } else if (!l3) {
            this.hmiMainThird = '';
        }
        const nextMainSig = this.hmiMain ? (this.hmiMain.l1 + '|' + this.hmiMain.l2 + '|' + this.hmiMain.l3) : '';
        if (this.hmiMainThird !== prevThird || nextMainSig !== prevMainSig) {
            this._hmiMainAt = Date.now();
            // 1.8.27: the song's title is only here (artist and album lines): its change is a new song
            const song = h0 && this.hmiMeta === h0 ? this._mainMenuTitle(h0) : '';
            if (h0 && song && prevSong && song !== prevSong) {   // (the time: trackProgress's own, which sees the new song)
                this.trackSinceMs = this._hmiMainAt;
                this._markTrackChanged();
                this._scheduleCoverRefetch();
            }
            this._notifyMediaChange('hmi_main');
        }
    }

    feedHmiMetadata(v, nowMs) {
        const now = typeof nowMs === 'number' ? nowMs : Date.now();
        const parsed = parseHmiPlayerMetadata(v);
        if (!parsed) return;
        if (parsed.empty) {
            if (!this._hmiEmptySince) this._hmiEmptySince = now;
            if (now - this._hmiEmptySince >= 5000) {
                this._clearDisconnectedMedia(now);
            } else if (!this._hmiEmptyTimer && !this._stopped) {
                this._hmiEmptyTimer = setTimeout(() => {
                    this._hmiEmptyTimer = null;
                    if (!this._stopped && this._hmiEmptySince && (Date.now() - this._hmiEmptySince >= 5000)) {
                        this._clearDisconnectedMedia(Date.now());
                    }
                }, 5100);
                if (this._hmiEmptyTimer && typeof this._hmiEmptyTimer.unref === 'function') {
                    this._hmiEmptyTimer.unref();
                }
            }
            return;
        }
        this._hmiEmptySince = 0;
        if (this._hmiEmptyTimer) {
            clearTimeout(this._hmiEmptyTimer);
            this._hmiEmptyTimer = null;
        }
        this._everActive = true;
        const prevMeta = this.hmiMeta;
        const prevKey = prevMeta ? (prevMeta.title + '|' + prevMeta.artist) : '';
        const prevArtist = prevMeta ? (prevMeta.artist || '') : '';
        const prevAlbum = prevMeta ? (prevMeta.album || '') : '';
        const prevTrackId = prevMeta ? prevMeta.trackId : null;
        const nextKey = parsed.title + '|' + parsed.artist;
        this.hmiMeta = parsed;
        this._hmiMetaAt = now;
        if (!this.source) this.source = 'HMI';
        // Drop stale non-playing MediaPlayer metadata when user switched HMI to a different source/show
        if (this.mpMeta && !this.mpPlaying &&
            this.mpMeta.artist !== parsed.title && this.mpMeta.artist !== parsed.artist &&
            this.mpMeta.title !== parsed.title) {
            this.mpMeta = null;
        }
        const trackIdChanged = parsed.trackId !== null && prevTrackId !== null && parsed.trackId !== prevTrackId;
        const albumChanged = Boolean(prevAlbum && parsed.album && parsed.album !== prevAlbum);
        const isLyricOnlyUpdate = !trackIdChanged && !albumChanged && Boolean(prevArtist && parsed.artist === prevArtist);
        // 1.8.27: the car's own track number changed: a new song, also when the lines stay the same (one album's songs)
        if (!prevKey || (prevKey !== nextKey && !isLyricOnlyUpdate) || trackIdChanged) {
            if (prevKey && prevKey !== nextKey) this.time = null;
            this._lastHmiProg = null;
            this._hmiProgAdvCount = 0;
            this._hmiProgStallSince = 0;
            this.trackSinceMs = now;
            this._markTrackChanged();
            this._scheduleCoverRefetch();
        } else if (!this.trackSinceMs) {
            this.trackSinceMs = now;
        }
        if (prevKey !== nextKey) {
            this._notifyMediaChange('hmi_meta');
        }
    }

    feedHmiProgress(v, nowMs) {
        const now = typeof nowMs === 'number' ? nowMs : Date.now();
        const t = parseTimeStruct(v);
        if (!t) {
            if (isObj(v) && v.hasProgress === false) {
                this.time = null;
                this._lastHmiProg = null;
                this._hmiProgAdvCount = 0;
                this._hmiProgStallSince = 0;
            }
            return;
        }
        const prev = this._lastHmiProg;
        if (prev) {
            const dtMs = now - prev.atMs;
            const dElap = t.elapsedSec - prev.elapsedSec;
            const durationChanged = Math.abs(t.totalSec - prev.totalSec) > 1.5;
            const trackRestarted = prev.elapsedSec > 8 && t.elapsedSec < 4;
            if (durationChanged || trackRestarted) {
                this._hmiProgAdvCount = 0;
                this._hmiProgStallSince = 0;
                this._markTrackChanged();
                this._scheduleCoverRefetch();
            }
            if ((dElap > 0.15 && dtMs >= 0 && dtMs < 15000) || (durationChanged && t.elapsedSec > 0)) {
                this._hmiProgAdvAt = now;
                this._hmiProgAdvCount++;
                this._hmiProgStallSince = 0;
                if (!this.playing) {
                    this.playing = true;
                    this._notifyMediaChange('hmi_play');
                }
            } else if (Math.abs(dElap) <= 0.15 && !durationChanged) {
                if (!this._hmiProgStallSince) this._hmiProgStallSince = prev.atMs;
                const activeMpStall = this._pickActiveMp();
                const mpStalePlay = Boolean(activeMpStall && activeMpStall.stateAt < this._hmiProgStallSince && (now - this._hmiProgStallSince >= 3000));
                if (this.playing && ((!this.mpPlaying && (now - this._hmiProgStallSince >= 2500)) || mpStalePlay)) {
                    this.playing = false;
                    this._notifyMediaChange('hmi_pause');
                }
            } else if (dElap < -0.5) {
                // Track restarted or seeked backward
                this._hmiProgStallSince = 0;
            }
        }
        this._lastHmiProg = { elapsedSec: t.elapsedSec, totalSec: t.totalSec, atMs: now };
        const activeMp = this._pickActiveMp();
        const mpHasFreshTime = Boolean(activeMp && activeMp.playing === true && activeMp.time && (now - activeMp.timeAt) < 2500);
        if (!mpHasFreshTime) {
            this.time = { elapsedSec: t.elapsedSec, totalSec: t.totalSec, atMs: now };
        }
    }

    feedHmiCoverArt(v, syncDecode, fromPoll) {
        if (!isObj(v)) return false;
        if (v.sink === 1 || v.sink === 2 || v.sink === 'FOND_LEFT' || v.sink === 'FOND_RIGHT') {
            if (!this.cover && !this._lateCover) this.coverWhy = 'only for another screen (' + v.sink + ')';
            return false;
        }
        const chunk = toBytesBuffer(v.coverArt || v.data || v.image || v.bytes || v.imageData || v.binaryData || v.picture);
        const uriStr = (typeof v.filePath === 'string' && v.filePath.trim()) ||
            (typeof v.coverArtUri === 'string' && v.coverArtUri.trim()) ||
            (typeof v.uri === 'string' && v.uri.trim()) ||
            (typeof v.path === 'string' && v.path.trim()) ||
            (typeof v.coverPath === 'string' && v.coverPath.trim()) ||
            (typeof v.artworkUri === 'string' && v.artworkUri.trim()) ||
            (typeof v.imageUri === 'string' && v.imageUri.trim()) || '';
        if ((!chunk || chunk.length === 0) && uriStr && /^(?:file:\/\/(?:localhost)?)?\//i.test(uriStr)) {
            this._loadCoverFile(uriStr, true);
            return true;
        }
        const cidRaw = normId(v.coverArtId);
        const trkRaw = normId(v.trackId);
        const cid = (cidRaw ? cidRaw : 'noid') + ':' + trkRaw;
        const rawTotal = typeof v.totalSize === 'number' && isFinite(v.totalSize) ? v.totalSize : -1;
        const totalSize = rawTotal > 0 ? rawTotal : (chunk && chunk.length > 0 ? chunk.length : 0);
        if (!fromPoll || totalSize > 0) this._hmiCoverSeen = totalSize > 0 ? totalSize + ' bytes' : '"none"';
        const offset = typeof v.offset === 'number' && isFinite(v.offset) && v.offset >= 0 ? v.offset : 0;

        if (!chunk || chunk.length === 0 || totalSize <= 0) {
            if (fromPoll) return false;
            if (totalSize === 0) {
                this._chunkState = null;
                // 1.8.29: the player's file that could not be read is the reason then, not hidden by this
                if (!this.cover) this.coverWhy = 'the car says this track has none' + (this.mpMeta && this.mpMeta.coverFile && this._fileWhy ? '; the player\'s file: ' + this._fileWhy : '');
                const wallNow = Date.now();
                this._lastEmptyCoverAt = wallNow;
                if (this._coverPending || !this.cover) {
                    if (!this._coverClearAt) {
                        this._coverClearAt = wallNow + 5000;
                    }
                    if (this.hmiMeta && !this._stopped && !this._hmiEmptyRefetchTimer) {
                        this._hmiEmptyRefetchTimer = setTimeout(() => {
                            this._hmiEmptyRefetchTimer = null;
                            if (!this._stopped && this.hmiMeta && this._coverPending) {
                                this._queryCoverArtNow();
                            }
                        }, 1500);
                        if (this._hmiEmptyRefetchTimer && typeof this._hmiEmptyRefetchTimer.unref === 'function') {
                            this._hmiEmptyRefetchTimer.unref();
                        }
                    }
                }
            }
            return false;
        }
        this._coverClearAt = 0;
        if (this._hmiEmptyRefetchTimer) {
            clearTimeout(this._hmiEmptyRefetchTimer);
            this._hmiEmptyRefetchTimer = null;
        }
        if (totalSize > MAX_BYTES) { this.coverWhy = 'too big: ' + Math.round(totalSize / 1024) + ' KB'; return false; }

        if (offset === 0 && chunk.length >= totalSize) {
            this._chunkState = null;
            const full = chunk.length === totalSize ? chunk : chunk.slice(0, totalSize);
            return this._applyCoverBytes(cid, full, Boolean(syncDecode));
        }

        // A cover in pieces (BCS NAV 1.8.1): they count in any order, each once. A re-read (getValue) brings back one
        // piece, often the last, and must not start the picture over; the first piece with other bytes is a new picture.
        let st = this._chunkState;
        const wall = Date.now();
        if (!st || st.id !== cid || st.totalSize !== totalSize) {
            // a transfer is running: the car's own pieces go on. 1.8.27: one that stopped (3 s without a piece) is
            // given up, or a picture missing one piece blocked every later re-read and the page stayed without one
            if (fromPoll && st && wall - st.at < 3000) return false;
            st = this._chunkState = { id: cid, totalSize, buf: Buffer.alloc(totalSize), got: [], at: wall };
        }
        st.at = wall;
        const end = Math.min(totalSize, offset + chunk.length);
        if (end <= offset) return false;
        if (st.got.some((g) => g[0] <= offset && g[1] >= end) && st.buf.compare(chunk, 0, end - offset, offset, end) !== 0) {
            if (fromPoll) return false;
            st.got = [];
        }
        chunk.copy(st.buf, offset, 0, end - offset);
        st.got.push([offset, end]);
        st.got.sort((p, q) => p[0] - q[0]);
        const joined = [];
        st.got.forEach((g) => {
            const l = joined[joined.length - 1];
            if (l && g[0] <= l[1]) l[1] = Math.max(l[1], g[1]);
            else joined.push(g.slice());
        });
        st.got = joined;
        if (joined.length === 1 && joined[0][0] === 0 && joined[0][1] >= totalSize) {
            this._chunkState = null;
            return this._applyCoverBytes(cid, st.buf, Boolean(syncDecode));
        }
        if (!this.cover) this.coverWhy = 'part of it came: ' + joined.map((g) => g[0] + '-' + g[1]).join(' ') + ' of ' + totalSize;
        return false;
    }

    feedMediaPlayerState(v, nowMs, instName) {
        const now = typeof nowMs === 'number' ? nowMs : Date.now();
        let raw = isObj(v)
            ? (v.playerState !== undefined ? v.playerState
                : (v.playState !== undefined ? v.playState
                    : (v.state !== undefined ? v.state
                        : (v.name !== undefined ? v.name : v.value))))
            : v;
        if (isObj(raw)) raw = raw.name !== undefined ? raw.name : raw.value;
        let playing = null;
        let explicitStop = false;
        if (typeof raw === 'number') {
            if (raw === 1) playing = true;
            else if (raw === 0 || raw === 2 || raw === 3 || raw === 4) {
                playing = false;
                if (raw === 0 || raw === 3 || raw === 4) explicitStop = true;
            }
        } else if (typeof raw === 'string') {
            if (/(^|_)PLAY(ING)?$/i.test(raw)) playing = true;
            else if (/PAUSE|STOP|IDLE|NONE|NOT_PLAY|INACTIVE/i.test(raw)) {
                playing = false;
                if (/STOP|IDLE|NONE|INACTIVE/i.test(raw)) explicitStop = true;
            }
        }
        if (playing === null) return;

        const slot = this._getMpSlot(instName);
        slot.playing = playing;
        slot.stateAt = now;
        slot.updatedAt = Math.max(slot.updatedAt, now);
        if (explicitStop && !this.hmiMeta) {
            slot.meta = null;
            slot.time = null;
        }

        const activeMp = this._pickActiveMp();
        this.mpPlaying = Boolean(activeMp && activeMp.playing === true);

        if (playing === true) {
            this._activeMpInst = slot.inst;
            this.source = slot.source;
            this._hmiProgStallSince = 0;
            if (slot.meta) {
                this.mpMeta = slot.meta;
                this.mpUpdatedAt = slot.metaAt || now;
            }
            if (slot.time) {
                this.time = slot.time;
            }
            if (!this.playing) {
                this.playing = true;
                this._notifyMediaChange('mp_play');
            }
            return;
        }

        // Another MediaPlayer instance (e.g. BT or USB) is actively playing -> ignore this idle instance's PAUSE
        if (activeMp && activeMp.playing === true && activeMp.inst !== slot.inst) {
            return;
        }

        const h = this.hmiMeta;
        const m = slot.meta;
        const owns = slot.inst === this._activeMpInst || !h || Boolean(m && (
            m.title === h.title || m.artist === h.artist || m.artist === h.title || m.album === h.artist
        )) || (slot.timeAt > 0 && now - slot.timeAt < 10000);
        if (!owns || (this._hmiProgAdvAt && (now - this._hmiProgAdvAt < 3500) && !m && slot.inst !== this._activeMpInst)) {
            return;
        }
        if (this.playing) {
            if (this.time) {
                const prog = this._computeProgress(now, true);
                if (prog) this.time = { elapsedSec: prog.elapsedSec, totalSec: prog.totalSec, atMs: now };
            }
            this.playing = false;
            this._notifyMediaChange('mp_pause');
        }
    }

    _noteKeys(inst, v) {
        const list = Array.isArray(v) ? v : (isObj(v) && Array.isArray(v.metadata) ? v.metadata : null);
        const size = (x) => {
            const b = toBytesBuffer(x) || (isObj(x) ? toBytesBuffer(x.byteBufferValue || x.binaryValue || x.bytes || x.data) : null);
            if (b) return b.length + ' bytes';
            const t = extractMetaValue(x, 0);
            return t ? (/^(?:file:\/\/|\/)/i.test(t) ? 'path' : /^[a-z][a-z0-9+.-]*:/i.test(t) ? t.split(':')[0].slice(0, 12) + ': address' : 'text') : 'empty';
        };
        const keys = (list || []).slice(0, 30).filter(isObj).map((e) => {
            const k = isObj(e.key) ? (e.key.name !== undefined ? e.key.name : e.key.value) : e.key, n = META_KEYS[k] || String(k);
            return String(k).slice(0, 24) + (/COVER|ART(?:WORK)?$|THUMB|IMAGE/i.test(n) || !META_KEYS[k] ? ' ' + size(e.value) : '');
        });
        this._mpKeys = this._mpKeys || Object.create(null);
        this._mpKeys[inst] = list ? keys.join(', ') || 'empty' : isObj(v) ? 'fields ' + Object.keys(v).slice(0, 20).join(' ') : typeof v;
    }

    feedMediaPlayerMetadata(v, nowMs, instName) {
        this._noteKeys(instName || 'CarPlayMedia', v);
        const now = typeof nowMs === 'number' ? nowMs : Date.now();
        const parsed = parseMediaPlayerMetadata(v);
        const slot = this._getMpSlot(instName);
        if (!parsed) {
            slot.meta = null;
            slot.time = null;
            if (slot.inst === this._activeMpInst) {
                const nextActive = this._pickActiveMp();
                this.mpMeta = nextActive ? nextActive.meta : null;
                if (!nextActive && !this.hmiMeta) {
                    this._activeMpInst = '';
                    this.time = null;
                    this.playing = false;
                    if (this.cover) {
                        this.cover = null;
                        this._coverUpdatedAt = 0;
                        this.coverRev++;
                    }
                    this._notifyMediaChange('disconnect');
                }
            }
            return;
        }
        if (slot.playing !== true && /^(Android Auto|Apple CarPlay)$/i.test(parsed.title) && !parsed.artist) {
            return;
        }

        const prev = slot.meta;
        const prevTrack = prev ? (prev.title + '|' + prev.artist) : '';
        const prevArtist = prev ? (prev.artist || '') : '';
        const prevAlbum = prev ? (prev.album || '') : '';
        const nextTrack = parsed.title + '|' + parsed.artist;
        const artistChanged = Boolean(prev && prevArtist && parsed.artist && prevArtist !== parsed.artist);
        const albumChanged = Boolean(prev && prevAlbum && parsed.album && prevAlbum !== parsed.album);
        const coverFileChanged = Boolean(parsed.coverFile && (!prev || parsed.coverFile !== prev.coverFile));
        const trackChanged = Boolean(!prev || artistChanged || albumChanged || coverFileChanged || (prevTrack !== nextTrack && !prevArtist));
        const isLyricOnlyUpdate = Boolean(prev && !artistChanged && !albumChanged && !coverFileChanged && prevArtist && parsed.artist === prevArtist && prev.title !== parsed.title);

        slot.meta = parsed;
        slot.metaAt = now;
        slot.updatedAt = Math.max(slot.updatedAt, now);

        const activeMp = this._pickActiveMp();
        if (activeMp && activeMp.playing === true && activeMp.inst !== slot.inst) {
            return;
        }

        this._activeMpInst = slot.inst;
        this.mpMeta = parsed;
        this.mpUpdatedAt = now;
        this._everActive = true;
        this.source = slot.source;

        if (trackChanged && !isLyricOnlyUpdate) {
            if (prev && (!slot.timeAt || now - slot.timeAt > 1500)) {
                this.time = null;
            }
            this._hmiProgAdvCount = 0;
            this.trackSinceMs = now;
            this._markTrackChanged();
        } else if (!this.trackSinceMs) {
            this.trackSinceMs = now;
        }
        if (parsed.coverBytes && hasImageMagic(parsed.coverBytes)) {
            this._applyCoverBytes('mp:' + slot.inst, parsed.coverBytes, false);
        } else if (parsed.coverFile && (coverFileChanged || !this.cover || this._coverPending)) {
            this._loadCoverFile(parsed.coverFile, true, slot.inst + '|' + parsed.title + '|' + parsed.coverFile);
        } else if (trackChanged && !isLyricOnlyUpdate) {
            this._scheduleCoverRefetch();
        }
        if (prevTrack !== nextTrack || !prev) {
            this._notifyMediaChange('mp_meta');
        }
    }

    feedMediaPlayerTime(v, nowMs, instName) {
        const now = typeof nowMs === 'number' ? nowMs : Date.now();
        const t = parseTimeStruct(v);
        if (!t) return;
        const slot = this._getMpSlot(instName);
        const prevTime = slot.time;
        const durationChanged = Boolean(prevTime && Math.abs(t.totalSec - prevTime.totalSec) > 1.5);
        const trackRestarted = Boolean(prevTime && prevTime.elapsedSec > 8 && t.elapsedSec < 4);
        slot.time = { elapsedSec: t.elapsedSec, totalSec: t.totalSec, atMs: now };
        slot.timeAt = now;
        slot.updatedAt = Math.max(slot.updatedAt, now);

        const activeMp = this._pickActiveMp();
        if (activeMp && activeMp.playing === true && activeMp.inst !== slot.inst) {
            return;
        }
        this.time = slot.time;
        if (!this._activeMpInst) this._activeMpInst = slot.inst;
        if (prevTime && (t.elapsedSec - prevTime.elapsedSec) > 0.15 && (now - prevTime.atMs) < 15000) {
            this._mpTimeAdvCount++;
            if (slot.playing !== false && !this.playing) {
                this.playing = true;
                this._notifyMediaChange('mp_play');
            }
        } else if (prevTime && Math.abs(t.elapsedSec - prevTime.elapsedSec) <= 0.15 && !durationChanged && (now - prevTime.atMs) >= 2500 && slot.playing !== true && this.playing) {
            this.playing = false;
            this._notifyMediaChange('mp_pause');
        }
        if (durationChanged || trackRestarted) {
            this._markTrackChanged();
            if (slot.meta && slot.meta.coverFile) {
                this._loadCoverFile(slot.meta.coverFile, true, slot.inst + '|' + slot.meta.title + '|' + slot.meta.coverFile);
            } else {
                this._scheduleCoverRefetch();
            }
        }
    }

    triggerBcClick(reason, nowMs) {
        const now = typeof nowMs === 'number' ? nowMs : Date.now();
        const src = reason || 'bc';
        const minGapMs = (this.lastBcSource && this.lastBcSource !== src) ? 650 : 160;
        if (this.lastBcAt > 0 && now - this.lastBcAt < minGapMs) return false;
        this.lastBcAt = now;
        this.bcClicks++;
        this.bcStep++;
        this.lastBcSource = src;
        this.pageIndex = (this.pageIndex + 1) % PAGES.length;
        if (typeof this.onBcClick === 'function') {
            try { this.onBcClick(this.bcStep, src); } catch (e) { /* ignore listener errors */ }
        }
        return true;
    }

    feedKombiSelection(v, nowMs) {
        if (!isObj(v)) return false;
        const c1 = typeof v.statusActivationInstrumentPackContent === 'number' && v.statusActivationInstrumentPackContent < 65535
            ? v.statusActivationInstrumentPackContent : null;
        const c2 = typeof v.statusActivationInstrumentPackBC === 'number' && v.statusActivationInstrumentPackBC < 2147483647
            ? v.statusActivationInstrumentPackBC : null;
        if (c1 === null && c2 === null) return false;
        this.rawKombiSel = String(c1) + ':' + String(c2);
        // Track statusActivationInstrumentPackBC (c2) exclusively whenever available:
        // statusActivationInstrumentPackContent (c1) changes automatically while driving
        // (drive mode banners, ACC, nav popups, Check Control) without pressing the BC button!
        if (c2 !== null) {
            this._kombiBcSeen = true;
            if (this._kombiBcBase === null) {
                this._kombiBcBase = c2;
                return false;
            }
            if (c2 !== this._kombiBcBase) {
                this._kombiBcBase = c2;
                return this.triggerBcClick('kombi_sel', nowMs);
            }
            return false;
        }
        if (this._kombiBcSeen) return false;
        const sig = String(c1);
        if (this._kombiSelBase === null) {
            this._kombiSelBase = sig;
            return false;
        }
        if (sig !== this._kombiSelBase) {
            this._kombiSelBase = sig;
            return this.triggerBcClick('kombi_sel', nowMs);
        }
        return false;
    }

    feedTurnSignal(v, nowMs) {
        if (!isObj(v)) return;
        this._lastTurnSignalAt = typeof nowMs === 'number' ? nowMs : Date.now();
    }

    feedStalk(v, nowMs, channel) {
        const now = typeof nowMs === 'number' ? nowMs : Date.now();
        const raw = isObj(v) ? v.operationColumnStalks : v;
        if (typeof raw !== 'number' || !isFinite(raw) || raw < 0 || raw >= 255) return false;
        this.rawStalk = raw;
        const chKey = channel || 'default';
        // Real BMW iDrive 7 (KOMBI4) hardware-verified bitmask on de.bmw.body.Light.IndicatorSteeringColumn:
        //   0x01 (1) = turn left, 0x02 (2) = turn right, 0x04 (4) = high-beam flash (Lichthupe),
        //   0x08 (8) = steady high beam, 0x40 (64) = BC button!
        const bcPressed = (raw & 0x40) !== 0;
        let st = this._stalkChannels[chKey];
        if (!st) {
            st = { bcDown: bcPressed, downAt: bcPressed ? now : 0 };
            this._stalkChannels[chKey] = st;
            this._stalkRest = raw;
            return false;
        }
        // Ignore if HBA button is actively pressed on the same event object
        if (isObj(v)) {
            const hba = String(v.statusPushButtonMainBeamAssistant || '').toUpperCase();
            if (hba && /GEDRUECKT|PRESSED|ACTIVE|ON/.test(hba) && !/KEINE|NOT|INACTIVE|OFF/.test(hba)) {
                st.bcDown = false;
                return false;
            }
        }
        if (bcPressed) {
            if (!st.bcDown) {
                st.bcDown = true;
                st.downAt = now;
            }
            return false;
        }
        // BC bit (0x40) released: short tap (<= 1200ms) counts as BC click; long press (> 1200ms trip reset) ignored
        if (st.bcDown) {
            const heldMs = now - st.downAt;
            st.bcDown = false;
            if (heldMs >= 0 && heldMs <= 1200) {
                return this.triggerBcClick('stalk_' + chKey, now);
            }
        }
        return false;
    }

    _computeProgress(nowMs, effectivePlaying) {
        if (!this.time || !(this.time.totalSec > 0)) return null;
        const isPlay = effectivePlaying !== undefined ? Boolean(effectivePlaying) : this.playing;
        const addSec = isPlay ? Math.max(0, (nowMs - this.time.atMs) / 1000) : 0;
        const elapsedSec = Math.min(this.time.totalSec, Math.max(0, this.time.elapsedSec + addSec));
        const totalSec = this.time.totalSec;
        return {
            elapsedSec,
            totalSec,
            remainSec: Math.max(0, totalSec - elapsedSec),
            frac: totalSec > 0 ? Math.min(1, Math.max(0, elapsedSec / totalSec)) : 0,
        };
    }

    demoSnapshot(nowMs) {
        const now = typeof nowMs === 'number' ? nowMs : Date.now();
        const totalSec = 208;
        const elapsedSec = ((now / 1000) % totalSec);
        return {
            active: true,
            everActive: true,
            playing: true,
            source: 'CarPlay',
            title: 'Midnight City',
            artist: 'M83',
            album: "Hurry Up, We're Dreaming",
            elapsedSec,
            totalSec,
            remainSec: totalSec - elapsedSec,
            frac: elapsedSec / totalSec,
            cover: getDemoCover(),
            coverRev: 1,
            trackSinceMs: 0,
            titleSinceMs: 0,
            rawShape: 'DEMO',
            page: PAGES[this.pageIndex] || 'media',
            bcStep: this.bcStep,
            bcClicks: this.bcClicks,
            lastBcSource: this.lastBcSource,
            rawStalk: this.rawStalk,
            rawKombiSel: this.rawKombiSel,
        };
    }

    snapshot(nowMs, isDemo) {
        const now = typeof nowMs === 'number' ? nowMs : Date.now();
        if (isDemo) return this.demoSnapshot(now);
        if (this._hmiEmptySince && now - this._hmiEmptySince >= 5000) {
            this._clearDisconnectedMedia(now);
        }
        if (this._coverClearAt && now >= this._coverClearAt) {
            this._coverClearAt = 0;
            // 1.8.27: the next song of the same album keeps its picture (the car may send "none" between songs and
            // not send the same picture again); another album's song loses the old one
            const album = this._albumKey();
            if (!(album && album === this._coverAlbum) && !this._playerNamesCover()) {
                this._lateCover = null;
                if (this.cover) {
                    this.cover = null;
                    this.coverRev++;
                }
                this._coverUpdatedAt = 0;
            }
        }

        let title = '';
        let artist = '';
        const h = this.hmiMeta;
        const activeMp = this._pickActiveMp();
        const m = activeMp ? activeMp.meta : this.mpMeta;
        const mAt = activeMp ? (activeMp.metaAt || 0) : (this.mpUpdatedAt || 0);
        const mPlaying = Boolean(activeMp && activeMp.playing === true);
        const hAt = this._hmiMetaAt || 0;
        const mpMatchesHmi = Boolean(h && m && m.explicitTitle && (
            m.title === h.title || m.artist === h.title || m.artist === h.artist || m.album === h.artist ||
            mPlaying
        ));
        // 1.8.27: the main menu named a newer song than the media player's: the main menu's
        const hmSong = h && h.metaOnly ? this._mainMenuTitle(h) : '';
        const mainNewer = Boolean(hmSong && m && m.title !== hmSong && (this._hmiMainAt || 0) > mAt);
        const mpFresherThanHmi = !mainNewer && Boolean(m && m.title && (
            !h ||
            (mPlaying && (!h.explicitTitle || mAt >= hAt)) ||
            (mAt > hAt && (mpMatchesHmi || !h.explicitTitle))
        ));

        if (mpFresherThanHmi) {
            title = m.title;
            artist = m.artist || (h ? (h.artist || (!h.explicitTitle ? h.title : '')) : '') || m.album || '';
        } else if (h && h.explicitTitle) {
            title = h.title;
            artist = h.artist || (mpMatchesHmi ? m.artist : '');
        } else if (!mainNewer && m && m.title && (!h || mpMatchesHmi)) {
            title = m.title;
            artist = m.artist || (h ? h.title : '') || '';
        } else if (h && h.metaOnly) {   // 1.8.27: artist and album only: the main menu's title, else the artist alone
            const song = this._mainMenuTitle(h);
            title = song || h.artist || h.title;
            artist = song ? (h.artist || '') : (h.artist ? h.album : '');
        } else if (h && this.hmiMainThird && h.firstType === 'ARTIST') {
            title = this.hmiMainThird;
            artist = h.title || h.artist || '';
        } else if (h) {
            title = h.title;
            artist = h.artist || '';
        } else if (m) {
            title = m.title;
            artist = m.artist || m.album || '';
        } else if (this.hmiMain && (this.hmiMain.l1 || this.hmiMain.l3)) {
            title = this.hmiMain.l3 || this.hmiMain.l1;
            artist = this.hmiMain.l3 ? (this.hmiMain.l1 || this.hmiMain.l2 || '') : (this.hmiMain.l2 || '');
        }

        const trackIdent = (h && h.trackId !== null && h.trackId !== undefined)
            ? ('ID:' + h.trackId)
            : (artist ? ('A:' + artist) : ('T:' + title));
        if (title && trackIdent !== this.trackKey) {
            if (this.trackKey || !this.trackSinceMs) {
                this.trackSinceMs = now;
            }
            this.trackKey = trackIdent;
        } else if (!title) {
            this.trackKey = '';
        }

        if (title && title !== this.titleKey) {
            this.titleKey = title;
            this.titleSinceMs = now;
        } else if (!title) {
            this.titleKey = '';
            this.titleSinceMs = 0;
        }

        const active = Boolean(title);
        const explicitMpPaused = Boolean(
            activeMp &&
            activeMp.playing === false &&
            activeMp.inst === this._activeMpInst &&
            !(this._hmiProgAdvAt > activeMp.stateAt + 300)
        );
        const hmiSilentPause = Boolean(
            this.playing &&
            !mPlaying &&
            this.time &&
            (now - this.time.atMs) >= 3500
        );
        const effectivePlaying = this.playing && !explicitMpPaused && !hmiSilentPause;
        const prog = active ? this._computeProgress(now, effectivePlaying) : null;

        let rawAlbum = '';
        if (mpFresherThanHmi) {
            rawAlbum = (m && m.album) || (mpMatchesHmi && h ? h.album : '') || '';
        } else if (h) {
            rawAlbum = h.album || (mpMatchesHmi && m ? m.album : '') || '';
        } else if (m) {
            rawAlbum = m.album || '';
        }
        const album = (rawAlbum && rawAlbum !== title && rawAlbum !== artist) ? rawAlbum : '';

        return {
            active,
            everActive: Boolean(this._everActive || active),
            playing: effectivePlaying,
            source: activeMp ? activeMp.source : (this.source || (m ? 'CarPlay' : '')),
            title,
            artist,
            album,
            elapsedSec: prog ? prog.elapsedSec : null,
            totalSec: prog ? prog.totalSec : null,
            remainSec: prog ? prog.remainSec : null,
            frac: prog ? prog.frac : null,
            cover: active ? this.cover : null,
            coverRev: this.coverRev,
            trackSinceMs: this.trackSinceMs || now,
            titleSinceMs: this.titleSinceMs || this.trackSinceMs || now,
            rawShape: h ? h.shape : (m ? (activeMp ? activeMp.source : 'CarPlayMeta') : '--'),
            page: PAGES[this.pageIndex] || 'media',
            bcStep: this.bcStep,
            bcClicks: this.bcClicks,
            lastBcSource: this.lastBcSource,
            rawStalk: this.rawStalk,
            rawKombiSel: this.rawKombiSel,
        };
    }

    start(ctx, log, opts) {
        this._stopped = false;
        const o = opts || {};
        if (!ctx || !ctx.signals || typeof ctx.signals.watch !== 'function') return;

        const addSub = (p, onReady) => {
            if (p && typeof p.then === 'function') {
                p.then((r) => {
                    if (!r) return;
                    if (this._stopped) {
                        try { if (r.shutdown) r.shutdown(); } catch (e) { /* ignore */ }
                        return;
                    }
                    this._subs.push(r);
                    if (onReady) onReady(r);
                }).catch(() => {});
            } else if (p) {
                this._subs.push(p);
                if (onReady) onReady(p);
            }
        };

        try {
            addSub(ctx.signals.watch(
                'de.bmw.infotainment.hmi.hmimediastate.HmiMediaState',
                'HMI_CID',
                {
                    playerMetadata: (v) => this.feedHmiMetadata(v, Date.now()),
                    mainMenuMetadata: (v) => this.feedHmiMainMenuMetadata(v),
                    trackProgress: (v) => this.feedHmiProgress(v, Date.now()),
                    coverArt: (v) => this.feedHmiCoverArt(v, false),
                },
                log
            ), (r) => { this._hmiSub = r; });
        } catch (e) { /* optional */ }

        const mpInsts = discoverMediaPlayerInstances(ctx.signals);
        try { this._mpAll = Object.keys(ctx.signals.loadConfig('de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer').instances).length; } catch (e) { /* not known */ }
        for (let i = 0; i < mpInsts.length; i++) {
            const inst = mpInsts[i];
            try {
                addSub(ctx.signals.watch(
                    'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer',
                    inst,
                    {
                        currentItemMetadata: (v) => this.feedMediaPlayerMetadata(v, Date.now(), inst),
                        currentItemTime: (v) => this.feedMediaPlayerTime(v, Date.now(), inst),
                        playerState: (v) => this.feedMediaPlayerState(v, Date.now(), inst),
                    },
                    log
                ), (r) => {
                    this._mpSubs.push({ inst, sub: r });
                    if (inst === 'CarPlayMedia' || !this._mpSub) this._mpSub = r;
                });
            } catch (e) { /* optional */ }
        }

        if (!o.skipStalk) {
            try {
                addSub(ctx.signals.watch(
                    'de.bmw.body.Light',
                    '1',
                    {
                        StatusFunctionsIndicators: (v) => this.feedTurnSignal(v, Date.now()),
                        IndicatorSteeringColumn: (v) => this.feedStalk(v, Date.now(), 'isc'),
                        IndicatorSteeringColumnComplete: (v) => this.feedStalk(v, Date.now(), 'isc_complete'),
                    },
                    log
                ));
            } catch (e) { /* optional */ }
        }
    }

    stop() {
        this._stopped = true;
        if (this._decodeTimer) {
            clearTimeout(this._decodeTimer);
            this._decodeTimer = null;
        }
        if (this._hmiEmptyTimer) {
            clearTimeout(this._hmiEmptyTimer);
            this._hmiEmptyTimer = null;
        }
        this._cancelCoverTimers();
        for (let i = 0; i < this._subs.length; i++) {
            const s = this._subs[i];
            try {
                if (s && typeof s.stop === 'function') s.stop();
                else if (s && typeof s.shutdown === 'function') s.shutdown();
            } catch (e) { /* ignore */ }
        }
        this._subs = [];
        this._mpSubs = [];
        this._hmiSub = null;
        this._mpSub = null;
    }
}

function resolveRightWidgetPage(settingsObj, media, isCharging, bcBase) {
    const s = settingsObj || {};
    if (!isCharging && s.rightWidgetMode && s.widgetMedia === undefined && s.widgetTrip === undefined && s.widgetTpms === undefined) {
        const legacyMode = s.rightWidgetMode;
        if (legacyMode === 'off') return 'off';
        if (legacyMode === 'media') return 'media';
        if (legacyMode === 'trip') return 'trip';
        if (legacyMode === 'tpms') return 'tpms';
    }
    const allowMedia = s.widgetMedia !== false;
    const allowTrip = s.widgetTrip !== false;
    const allowTpms = Boolean(s.widgetTpms);
    const enabled = [];
    if (isCharging) enabled.push('charging');
    if (allowMedia) enabled.push('media');
    if (allowTrip) enabled.push('trip');
    if (allowTpms) enabled.push('tpms');
    if (!enabled.length) return 'off';

    const activeEnabled = (!isCharging && allowMedia && !(media && (media.active || media.everActive)) && enabled.length > 1)
        ? enabled.filter((p) => p !== 'media')
        : enabled;
    const cycle = activeEnabled.concat(['off']);
    const stepRaw = (media && typeof media.bcStep === 'number') ? media.bcStep
        : (media && typeof media.bcClicks === 'number' ? media.bcClicks
            : (media && media.page ? Math.max(0, PAGES.indexOf(media.page)) : 0));
    const base = (typeof bcBase === 'number' && isFinite(bcBase)) ? bcBase : 0;
    const relStep = stepRaw - base;
    const idx = ((relStep % cycle.length) + cycle.length) % cycle.length;
    return cycle[idx];
}

module.exports = {
    COVER_SIDE,
    PAGES,
    MediaTracker,
    parseHmiPlayerMetadata,
    parseMediaPlayerMetadata,
    parseTimeStruct,
    paginateTitle,
    computeTitleMarquee,
    resolveRightWidgetPage,
    cleanMediaText,
    fnv1aHex,
    normId,
    getDemoCover,
    discoverMediaPlayerInstances,
    sourceLabelForInstance,
};
