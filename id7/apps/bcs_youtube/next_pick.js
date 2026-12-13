'use strict';
/* BCS: which video comes next (Next, the steering wheel, autoplay): from YouTube's watch-next list, in its own order
 * (its first is what YouTube would play), always the same pick for the same list. Music (an MV, a song, a music
 * channel; K-pop by its labels too) is followed by the most alike music among YouTube's first 20: a music video (4),
 * the same scene - K-pop (4), the same script - Korean, Japanese, Chinese, Latin (2), the same artist (1, so other
 * artists of the kind come too). Anything else: among YouTube's first five, one matching the search the video came
 * from, then the same channel (the next episode); else YouTube's first. */
const MUSIC_TITLE = /(\bm\/?v\b|official (music )?video|music video|official audio|lyric|\blive\b|\bcover\b|\bremix\b|\bfeat\.|\bft\.|\bost\b|\bsong\b|\bkaraoke\b|歌|曲|音樂|音乐|뮤직비디오|노래|歌詞|主題歌)/i;
const MUSIC_CHANNEL = /(vevo|- topic$|\bmusic\b|\brecords?\b|\bentertainment\b|音樂|音乐|뮤직)/i;
const KPOP = /(hybe|smtown|\bsm ?town\b|\bjyp\b|\byg ?(ent|family)?\b|1the ?k|stone music|\bmnet\b|kbs ?(kpop|world)|sbs ?kpop|mbc ?kpop|starship|cube ent|pledis|woollim|\bfnc\b|\brbw\b|k-?pop|big ?hit|bangtan|kakao ?(m|ent)|genie music|\bm2\b|the k-pop|\bstudio choom\b|dingo music)/i;
const str = (v) => String(v || '');
const low = (v) => str(v).toLowerCase();
const isMusic = (x) => !!x && (MUSIC_TITLE.test(str(x.title)) || MUSIC_CHANNEL.test(str(x.channel)));
const scriptOf = (t) => (/[가-힯ᄀ-ᇿ㄰-㆏]/.test(t) ? 'ko' : /[぀-ヿ]/.test(t) ? 'ja'
    : /[一-鿿]/.test(t) ? 'zh' : /[a-z]/i.test(t) ? 'lat' : '');
const isKpop = (x) => !!x && (KPOP.test(str(x.title) + ' ' + str(x.channel)) || scriptOf(str(x.title)) === 'ko');

/** now: {title, channel} of the video playing; cands: the playable list in YouTube's order (not played, no Shorts
 *  unless shown); q: the search it came from ('' if none). The pick, or null for an empty list. */
function pickNext(now, cands, q) {
    if (!cands || !cands.length) return null;
    const ch = low(now && now.channel);
    if (isMusic(now) || isKpop(now)) {
        const k = isKpop(now), sc = scriptOf(str(now.title));
        const score = (x) => (isMusic(x) ? 4 : 0) + (k && isKpop(x) ? 4 : 0) + (sc && scriptOf(str(x.title)) === sc ? 2 : 0) + (ch && low(x.channel) === ch ? 1 : 0);
        let best = null, bs = -1;
        cands.slice(0, 20).forEach((x) => { const v = score(x); if (v > bs) { bs = v; best = x; } });
        return best || cands[0];
    }
    const query = low(q).trim(), top5 = cands.slice(0, 5);
    const words = query ? [query].concat(query.split(/\s+/).filter((w) => w.length > 1)) : [];
    return (words.length && top5.find((x) => words.some((w) => low(x.title).indexOf(w) >= 0)))
        || (ch && top5.find((x) => low(x.channel) === ch)) || cands[0];
}
module.exports = { pickNext, isMusic, isKpop, scriptOf };
