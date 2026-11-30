export const CLIP_LENGTH = 20;
export const MAX_START = 86399;

export function youtubeId(input) {
  if (typeof input !== 'string') return null;
  try {
    const url = new URL(input.trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    const path = url.pathname.split('/').filter(Boolean);
    let id;
    if (url.hostname === 'youtu.be' && path.length === 1) id = path[0];
    if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
      if (url.pathname === '/watch') id = url.searchParams.get('v');
      if (path.length === 2 && ['shorts', 'embed', 'live'].includes(path[0])) id = path[1];
    }
    return typeof id === 'string' && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function parseTime(input) {
  const value = input.normalize('NFKC').trim();
  if (!/^\d{1,4}:\d{2}$|^\d{1,2}:\d{2}:\d{2}$/.test(value)) return null;
  const parts = value.split(':').map(Number);
  if (parts.slice(1).some(part => part >= 60)) return null;
  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  return seconds <= MAX_START ? seconds : null;
}

export function formatTime(value) {
  const time = Math.max(0, Math.floor(value));
  return `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`;
}

export function youtubeLink(videoId, start = 0) {
  return `https://www.youtube.com/watch?v=${videoId}&t=${Math.floor(start)}s`;
}

export function audioSource(input) {
  if (typeof input !== 'string' || input.length > 1600) return null;
  try {
    const url = new URL(input.trim());
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    if (/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|googlevideo\.com)$/i.test(url.hostname)) return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

export function parseLyrics(input = '') {
  if (typeof input !== 'string' || input.length > 8000) throw new Error('歌詞は8000文字以内にしてください。');
  const rows = input.split(/\r?\n/).filter(line => line.trim());
  if (rows.length > 60) throw new Error('歌詞は60行以内にしてください。');
  const cues = rows.map((row, index) => {
    const match = row.trim().match(/^\[(\d{1,4}:\d{2})(\.\d{1,3})?\]\s*(.+)$/);
    const time = match ? parseTime(match[1]) : null;
    const text = match?.[3].trim();
    if (time === null || !text || text.length > 160) {
      throw new Error(`歌詞の${index + 1}行目を［時刻］歌詞の形式で入力してください。例 [1:12.5] 歌詞`);
    }
    return { time: time + Number(match[2] || 0), text };
  }).sort((a, b) => a.time - b.time);
  if (cues.some((cue, index) => index > 0 && cues[index - 1].time === cue.time)) {
    throw new Error('歌詞の各行には違う時刻を指定してください。');
  }
  return cues;
}

export function lyricAt(cues, time) {
  let index = cues.length - 1;
  while (index >= 0 && cues[index].time > time) index -= 1;
  return index;
}
