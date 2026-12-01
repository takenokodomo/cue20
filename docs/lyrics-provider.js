import { CLIP_LENGTH, MAX_START, lyricAt } from './shared.js?v=389605a46c0e';

const provider = 'https://lrclib.net';
const clientName = 'CUE20/1.0 (https://github.com/takenokodomo/cue20)';
const normalize = value => String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

function parseLrc(text) {
  const byTime = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(/^((?:\[\d{1,4}:\d{2}(?:[.:]\d{1,3})?\])+)(.*)$/);
    if (!match) continue;
    const content = match[2].trim();
    if (!content || content.length > 250) continue;
    for (const [, minutes, seconds, fraction] of match[1].matchAll(/\[(\d{1,4}):(\d{2})(?:[.:](\d{1,3}))?\]/g)) {
      const time = Number(minutes) * 60 + Number(seconds) + Number(`0.${fraction || '0'}`);
      if (Number(seconds) < 60 && time <= MAX_START) byTime.set(time, content);
    }
  }
  return [...byTime].sort(([left], [right]) => left - right).map(([time, text]) => ({ time, text }));
}

export function createLyricsLookup(fetchRecord = (...args) => fetch(...args)) {
  const cache = new Map();
  const pending = new Map();
  let retryAt = 0;

  async function query(title, artist, key) {
    if (Date.now() < retryAt) throw new Error('Lyrics provider busy');
    const search = new URLSearchParams({ track_name: title, artist_name: artist });
    const response = await fetchRecord(`${provider}/api/search?${search}`, {
      headers: { 'Lrclib-Client': clientName, Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (response.status === 429 || response.status === 503) {
      const retry = response.headers.get('retry-after');
      const seconds = /^\d+$/.test(retry || '') ? Number(retry) : 0;
      retryAt = Math.max(Date.now() + 15000, seconds ? Date.now() + seconds * 1000 : Date.parse(retry) || 0);
    }
    if (!response.ok) throw new Error('Lyrics provider unavailable');
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('Invalid lyrics response');
    const records = data.filter(item => Number.isInteger(item?.id) && normalize(item.trackName) === normalize(title) &&
      normalize(item.artistName) === normalize(artist) && typeof item.syncedLyrics === 'string' && item.syncedLyrics.length <= 24000)
      .map(item => ({ id: item.id, duration: item.duration, cues: parseLrc(item.syncedLyrics) }))
      .filter(item => item.cues.length);
    if (cache.size >= 96) cache.delete(cache.keys().next().value);
    cache.set(key, { records, expires: Date.now() + (records.length ? 45 : 8) * 60000 });
    return records;
  }

  return async function lookup(title, artist, start, duration) {
    const key = JSON.stringify([normalize(title), normalize(artist)]);
    const stored = cache.get(key);
    let records = stored?.expires > Date.now() ? stored.records : null;
    if (!records) {
      if (!pending.has(key)) pending.set(key, query(title, artist, key).finally(() => pending.delete(key)));
      records = await pending.get(key);
    }
    const matched = duration ? records.filter(record => Number.isFinite(record.duration) &&
      Math.abs(record.duration - duration) <= Math.max(8, Math.min(20, duration * .06)))
      .sort((a, b) => Math.abs(a.duration - duration) - Math.abs(b.duration - duration)) : records;
    const found = matched[0];
    if (!found) return { lyrics: [] };
    const first = Math.max(0, lyricAt(found.cues, start));
    const lyrics = found.cues.slice(first).filter(cue => cue.time < start + CLIP_LENGTH);
    return { lyrics, source: 'LRCLIB' };
  };
}

export const lookupLyrics = createLyricsLookup();
