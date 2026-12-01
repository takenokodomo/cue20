import { CLIP_LENGTH, formatTime, lyricAt, youtubeLink } from './shared.js?v=389605a46c0e';

let active;
let youtubeApi;

function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (youtubeApi) return youtubeApi;
  youtubeApi = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    const timeout = setTimeout(fail, 12000);
    function fail() {
      clearTimeout(timeout);
      script.remove();
      reject(new Error('YouTube API unavailable'));
    }
    script.onerror = fail;
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      resolve(window.YT);
    };
    document.head.append(script);
  }).catch(error => {
    youtubeApi = undefined;
    throw error;
  });
  return youtubeApi;
}

export function closePlayback() {
  active?.close();
}

export function openPlayback(options) {
  closePlayback();
  return options.videoId ? openYouTube(options) : openAudio(options);
}

function createPanel(host, media, lyrics, statusText, { showEmpty = false, pending = false } = {}) {
  let cues = lyrics;
  let cueIndex;
  let lyricTime = 0;
  const panel = document.createElement('div');
  panel.className = 'player-shell';

  const status = document.createElement('p');
  status.className = 'player-info';
  status.setAttribute('aria-live', 'polite');
  status.textContent = statusText;

  const textBlock = document.createElement('div');
  textBlock.className = 'lyrics';
  textBlock.hidden = !lyrics.length && !showEmpty && !pending;
  const label = document.createElement('p');
  label.className = 'lyrics-title';
  label.textContent = '歌詞';
  const before = document.createElement('p');
  const current = document.createElement('p');
  current.className = lyrics.length ? 'lyrics-active' : 'lyrics-empty';
  if (!lyrics.length) current.textContent = pending ? '同期歌詞を検索中…' : '歌詞は登録されていません。';
  const after = document.createElement('p');
  const sourceLink = document.createElement('a');
  sourceLink.className = 'lyrics-source';
  sourceLink.href = 'https://lrclib.net/';
  sourceLink.target = '_blank';
  sourceLink.rel = 'noopener';
  sourceLink.textContent = 'LRCLIB';
  sourceLink.hidden = true;
  textBlock.append(label, before, current, after, sourceLink);

  const replay = document.createElement('button');
  replay.className = 'button secondary';
  replay.type = 'button';
  replay.hidden = true;
  replay.textContent = 'もう一度聴く';
  panel.append(status, media, textBlock, replay);
  host.replaceChildren(panel);
  host.hidden = false;

  function showLyrics(time) {
    lyricTime = time;
    if (!cues.length) return;
    const index = lyricAt(cues, time);
    if (cueIndex === index) return;
    cueIndex = index;
    before.textContent = cues[index - 1]?.text || '';
    current.textContent = cues[index]?.text || 'このあと歌詞が表示されます';
    after.textContent = cues[index + 1]?.text || '';
  }

  function setLyrics(next, { source, message } = {}) {
    cues = next;
    cueIndex = undefined;
    textBlock.hidden = false;
    sourceLink.hidden = !(next.length && source === 'LRCLIB');
    current.className = next.length ? 'lyrics-active' : 'lyrics-empty';
    if (next.length) showLyrics(lyricTime);
    else current.textContent = message || 'この区間の同期歌詞が見つかりません。';
  }

  return { panel, status, replay, showLyrics, setLyrics };
}

function openAudio({ host, audioUrl, start = 0, title, clip = true, lyrics = [], lyricsPending, onClose, onTime }) {
  const end = start + CLIP_LENGTH;
  let timer;
  let finished = false;
  const audio = document.createElement('audio');
  audio.controls = true;
  audio.setAttribute('controlslist', 'nodownload noplaybackrate');
  audio.setAttribute('aria-label', `${title || '曲'}の音声プレイヤー`);
  audio.preload = 'metadata';
  audio.src = audioUrl;
  const initialStatus = clip ? `${formatTime(start)} 〜 ${formatTime(end)}` : '音声を聴きながら開始位置を選べます。';
  const { status, replay, showLyrics, setLyrics } = createPanel(host, audio, lyrics, initialStatus, { pending: lyricsPending });

  const controller = {
    getTime: () => audio.readyState ? audio.currentTime : null,
    getDuration: () => Number.isFinite(audio.duration) ? audio.duration : 0,
    setLyrics(next, info) { if (active === controller) setLyrics(next, info); },
    close() {
      if (active !== controller) return;
      active = undefined;
      clearInterval(timer);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      host.replaceChildren();
      host.hidden = true;
      onClose?.();
    },
  };
  active = controller;

  function finish() {
    if (active !== controller || finished) return;
    finished = true;
    audio.pause();
    clearInterval(timer);
    const duration = controller.getDuration();
    status.textContent = duration && duration < end ? '音源の最後まで再生しました。' : `${formatTime(end)} で再生を終了しました。`;
    replay.hidden = false;
  }

  function update() {
    if (active !== controller) return;
    const time = controller.getTime();
    onTime?.(time, controller.getDuration());
    if (time === null) return;
    showLyrics(clip ? Math.max(start, Math.min(time, end)) : time);
    if (clip && time >= end && !audio.seeking) finish();
  }

  function playFromStart() {
    finished = false;
    replay.hidden = true;
    audio.currentTime = start;
    audio.play().catch(() => {
      if (active === controller && !audio.error) status.textContent = 'プレイヤーの再生ボタンをタップしてください。';
    });
  }

  audio.addEventListener('loadedmetadata', () => {
    if (clip && controller.getDuration() && start >= controller.getDuration()) {
      audio.pause();
      status.textContent = '開始位置が音源の長さを超えています。';
    }
    update();
  });
  audio.addEventListener('play', () => {
    if (active !== controller) return;
    if (clip && (finished || audio.currentTime < start || audio.currentTime >= end)) audio.currentTime = start;
    finished = false;
    replay.hidden = true;
  });
  audio.addEventListener('playing', () => {
    if (active !== controller) return;
    if (clip) status.textContent = `${formatTime(start)} 〜 ${formatTime(end)} を再生中`;
    clearInterval(timer);
    timer = setInterval(update, 50);
    update();
  });
  audio.addEventListener('pause', () => clearInterval(timer));
  audio.addEventListener('timeupdate', update);
  audio.addEventListener('seeked', () => {
    if (active !== controller) return;
    if (clip && audio.currentTime < start && (!controller.getDuration() || start < controller.getDuration())) audio.currentTime = start;
    else update();
  });
  audio.addEventListener('ended', () => { if (clip) finish(); });
  audio.addEventListener('error', () => {
    if (active !== controller) return;
    clearInterval(timer);
    status.textContent = '音源を再生できません。ブラウザで再生できる音声ファイルのURLか確認してください。';
    onTime?.(null, 0);
  });
  replay.addEventListener('click', playFromStart);
  showLyrics(start);
  if (clip) playFromStart();
  return controller;
}

function openYouTube({ host, videoId, start = 0, title, clip = true, lyrics = [], lyricsPending, onClose, onTime }) {
  const end = start + CLIP_LENGTH;
  const range = `${formatTime(start)} 〜 ${formatTime(end)}`;
  let player;
  let timer;
  let readyTimeout;
  let ready = false;
  let failed = false;
  let finished = false;
  let checkedStart = false;

  const frameBox = document.createElement('div');
  frameBox.className = 'player-video';
  const iframe = document.createElement('iframe');
  const query = new URLSearchParams({ enablejsapi: '1', origin: location.origin, playsinline: '1', rel: '0' });
  if (clip) {
    query.set('start', start);
    query.set('end', end);
    query.set('autoplay', '1');
  }
  iframe.src = `https://www.youtube.com/embed/${videoId}?${query}`;
  iframe.title = `${title || '動画'} — YouTube プレイヤー`;
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  iframe.allowFullscreen = true;
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  frameBox.append(iframe);

  const initialStatus = clip ? range : '動画を再生して、好きなところで位置を選んでください。';
  const { panel, status, replay, showLyrics, setLyrics } = createPanel(host, frameBox, lyrics, initialStatus,
    { showEmpty: true, pending: lyricsPending });
  panel.className += ' youtube-player';
  const link = document.createElement('a');
  link.className = 'player-link';
  link.href = youtubeLink(videoId, start);
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = 'YouTubeで聴く ↗';
  panel.append(link);

  const controller = {
    getTime: () => ready ? player.getCurrentTime() : null,
    getDuration: () => ready ? player.getDuration() : 0,
    setLyrics(next, info) { if (active === controller) setLyrics(next, info); },
    close() {
      if (active !== controller) return;
      active = undefined;
      clearInterval(timer);
      clearTimeout(readyTimeout);
      player?.destroy();
      host.replaceChildren();
      host.hidden = true;
      onClose?.();
    },
  };
  active = controller;

  function fail() {
    if (active !== controller || failed) return;
    failed = true;
    ready = false;
    clearTimeout(readyTimeout);
    clearInterval(timer);
    player?.destroy();
    player = undefined;
    frameBox.replaceChildren();
    frameBox.hidden = true;
    replay.hidden = true;
    status.textContent = '埋め込みで再生できません。指定した位置から YouTube で再生できます。';
    onTime?.(null, 0);
  }

  function finish() {
    if (finished) return;
    finished = true;
    const duration = controller.getDuration();
    status.textContent = duration && duration < end ? '動画の最後まで再生しました。' : `${formatTime(end)} で再生を終了しました。`;
    replay.hidden = false;
  }

  function tick() {
    if (active !== controller || !ready) return;
    const time = controller.getTime();
    const duration = controller.getDuration();
    onTime?.(time, duration);
    if (!Number.isFinite(time)) return;
    showLyrics(clip ? Math.max(start, Math.min(time, end)) : time);
    if (!clip || finished || player.getPlayerState() !== 1) return;
    if (duration && start >= duration) {
      player.pauseVideo();
      status.textContent = '開始位置が動画の長さを超えています。';
      return;
    }
    if (!checkedStart) {
      checkedStart = true;
      if (time < start - 0.35) player.seekTo(start, true);
    }
    if (time >= end) {
      player.pauseVideo();
      finish();
    }
  }

  function playFromStart() {
    if (!ready) return;
    finished = false;
    checkedStart = false;
    replay.hidden = true;
    status.textContent = range;
    player.loadVideoById({ videoId, startSeconds: start, endSeconds: end });
  }

  replay.addEventListener('click', playFromStart);
  showLyrics(start);
  loadYouTubeApi().then(YT => {
    if (active !== controller) return;
    readyTimeout = setTimeout(fail, 11000);
    player = new YT.Player(iframe, {
      events: {
        onReady() {
          if (active !== controller || failed) return;
          clearTimeout(readyTimeout);
          ready = true;
          timer = setInterval(tick, 100);
        },
        onStateChange(event) {
          if (active !== controller || !ready) return;
          if (event.data === 1) {
            if (clip && finished) return playFromStart();
            if (clip) status.textContent = `${range} を再生中`;
            tick();
          }
          if (event.data === 0 && clip && checkedStart) finish();
        },
        onError: fail,
        onAutoplayBlocked() {
          if (active === controller && !failed) status.textContent = '動画内の再生ボタンをタップしてください。';
        },
      },
    });
  }).catch(fail);

  return controller;
}
