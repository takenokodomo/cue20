import { CLIP_LENGTH, MAX_START, audioSource, formatTime, parseLyrics, parseTime, youtubeId } from './shared.js?v=389605a46c0e';
import { closePlayback, openPlayback } from './player.js?v=389605a46c0e';
import { createStories } from './stories.js?v=389605a46c0e';
import { firebaseConfig, googleMode, sitePath } from './site-config.js?v=389605a46c0e';
import { request, signInWithGoogle, signOutFromGoogle } from './client-api.js?v=389605a46c0e';

const $ = selector => document.querySelector(selector);
const composeDialog = $('#compose-dialog');
const identityDialog = $('#identity-dialog');
const postForm = $('#post-form');
const nicknameForm = $('#nickname-form');
const authForm = $('#app-auth');
const timeInput = $('#start');
const mediaInput = $('#media-url');
const capture = $('#capture');
const dateLabel = new Intl.DateTimeFormat('ja-JP', { month: 'short', day: 'numeric' });

let me = null;
let saved = new Set();
let view;
let nextCursor;
let feedRequest;
let feedPlayer;
let composePlayer;
let knownDuration;
let pendingAction;
let toastTimeout;
let registering = false;
const saving = new Set();
const stories = createStories({
  play: playTrack, setBookmark, save: id => requireProfile({ type: 'save', id }), visitAuthor: navigate,
});

function toast(text) {
  const target = $('#toast');
  clearTimeout(toastTimeout);
  target.hidden = false;
  target.textContent = text;
  toastTimeout = setTimeout(() => { target.hidden = true; }, 3400);
}

function showFormError(form, text = '') {
  const help = form.querySelector('.form-error');
  help.textContent = text;
  help.hidden = !text;
  if (text) help.scrollIntoView({ block: 'nearest' });
}

function getView() {
  const params = new URL(location.href).searchParams;
  if (params.get('view') === 'saved') return { type: 'saved' };
  if (params.get('author')) return { type: 'author', id: params.get('author') };
  return { type: 'home' };
}

function navigate(href) {
  const url = new URL(href, location.href);
  if (location.href !== url.href) history.pushState(null, '', url);
  scrollTo({ top: 0, behavior: 'instant' });
  loadView();
  $('#feed-heading').focus({ preventScroll: true });
}

function setFeedStatus(text = '', action) {
  const block = $('#feed-status');
  block.hidden = !text;
  block.replaceChildren();
  if (!text) return;
  const paragraph = document.createElement('p');
  paragraph.textContent = text;
  block.append(paragraph);
  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button secondary';
    button.textContent = action.label;
    button.addEventListener('click', action.run);
    block.append(button);
  }
}

async function initializeIdentity() {
  const result = await request('/api/me');
  me = result;
  $('#account-label').textContent = me.profile?.nickname || (me.signedIn ? '名前を設定' : 'ログイン');
  if (me.profile) {
    try {
      saved = new Set(await request('/api/saves?ids=1'));
    } catch (error) {
      toast(error.message);
    }
  }
  updateBookmarks();
}

function loadView() {
  closePlayback();
  stories.clear();
  view = getView();
  nextCursor = null;
  $('#cards').replaceChildren();
  $('#more').hidden = true;
  $('#stories').hidden = view.type !== 'home';
  $('#back-home').hidden = view.type === 'home';
  $('#sort').hidden = view.type === 'saved';
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === view.type) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('#feed-heading').textContent = { home: 'みんなのノート', saved: 'あとで聴く', author: '投稿者の選曲' }[view.type];
  $('#feed-description').hidden = view.type === 'home';
  $('#feed-description').textContent = {
    home: '',
    saved: '保存した曲を、好きなときにもう一度。',
    author: 'この人が紹介した曲を新着順で表示しています。',
  }[view.type];
  loadPage();
}

async function loadPage(cursor) {
  const current = view;
  feedRequest?.abort();
  const run = new AbortController();
  feedRequest = run;
  if (!cursor) setFeedStatus('投稿を読み込んでいます…');
  $('#more').disabled = true;
  try {
    await initialIdentity;
    if (run.signal.aborted) return;
    if (googleMode && !firebaseConfig) {
      setFeedStatus('Googleログインと共有データの設定を準備しています。');
      return;
    }
    if (current.type !== 'saved' && me?.standalone && !me.signedIn) {
      setFeedStatus('ログインすると、友達の投稿と歌詞を見られます。',
        { label: 'ログイン', run: () => requireProfile({ type: 'account' }) });
      return;
    }
    if (current.type === 'saved') {
      if (!me?.profile) {
        setFeedStatus(me?.signedIn ? 'ニックネームを設定すると、保存した曲を見られます。' : 'ログインすると、自分が保存した曲を見られます。',
          { label: me?.signedIn ? 'ニックネームを設定' : 'ログイン', run: () => requireProfile({ type: 'saved' }) });
        return;
      }
    }
    const params = new URLSearchParams();
    if (current.type === 'author') params.set('author', current.id);
    if (cursor) params.set('cursor', cursor);
    const route = current.type === 'saved' ? 'saves' : 'feed';
    const result = await request(`/api/${route}?${params}`, 'GET', undefined, run.signal);
    if (run.signal.aborted) return;
    if (result.nickname) $('#feed-heading').textContent = `${result.nickname}の選曲`;
    const cards = $('#cards');
    cards.append(...result.items.map(cardFor));
    if (current.type === 'home') stories.add(result.items);
    nextCursor = result.cursor;
    $('#more').hidden = !nextCursor;
    if (cards.childElementCount) setFeedStatus();
    else showEmpty(current.type);
  } catch {
    if (run.signal.aborted) return;
    setFeedStatus('一覧を読み込めませんでした。', { label: 'もう一度読み込む', run: () => loadPage(cursor) });
  } finally {
    if (!run.signal.aborted) $('#more').disabled = false;
  }
}

function showEmpty(type) {
  if (type === 'saved') {
    setFeedStatus('保存した曲はまだありません。投稿のしおりをタップして保存できます。',
      { label: 'みんなのノートを見る', run: () => navigate(sitePath()) });
  } else if (type === 'home') {
    setFeedStatus('まだノートがありません。好きな曲の20秒を最初のノートにしてみませんか？',
      { label: 'ノートを書く', run: () => requireProfile({ type: 'compose' }) });
  } else {
    setFeedStatus('この人はまだ曲を投稿していません。');
  }
}

function setBookmark(button, id) {
  const isSaved = saved.has(id);
  const label = isSaved ? 'あとで聴くから解除' : 'あとで聴くに保存';
  button.setAttribute('aria-pressed', String(isSaved));
  button.setAttribute('aria-label', label);
  button.title = label;
  button.disabled = saving.has(id);
}

function updateBookmarks() {
  for (const button of document.querySelectorAll('.bookmark[data-id]')) setBookmark(button, button.dataset.id);
}

function playTrack(post, options) {
  const canLookUp = Boolean(options.clip !== false && !post.lyrics?.length && post.title.trim() && post.artist.trim());
  const aborter = new AbortController();
  let timer;
  let requested = false;
  const playback = openPlayback({
    ...options,
    title: post.title, audioUrl: post.audioUrl, videoId: post.videoId, start: post.start,
    lyrics: post.lyrics, lyricsPending: canLookUp,
    onClose() {
      clearTimeout(timer);
      aborter.abort();
      options.onClose?.();
    },
    onTime(time, duration) {
      options.onTime?.(time, duration);
      if (canLookUp && duration > 0) fetchLyrics(duration);
    },
  });

  async function fetchLyrics(duration = 0) {
    if (requested || aborter.signal.aborted) return;
    requested = true;
    clearTimeout(timer);
    const params = new URLSearchParams({ title: post.title.trim(), artist: post.artist.trim(), start: post.start, duration });
    try {
      const { lyrics, source } = await request(`/api/lyrics?${params}`, 'GET', undefined, aborter.signal);
      playback.setLyrics(lyrics, { source });
    } catch {
      if (!aborter.signal.aborted) playback.setLyrics([], { message: '歌詞を取得できませんでした。' });
    }
  }

  if (canLookUp && !requested) timer = setTimeout(fetchLyrics, 1800);
  return playback;
}

function cardFor(post) {
  const card = $('#card-template').content.firstElementChild.cloneNode(true);
  card.dataset.id = post.id;
  card.querySelector('h3').textContent = post.title;
  card.querySelector('.artist').textContent = post.artist;
  card.querySelector('.note').textContent = post.note;
  card.querySelector('.author-name').textContent = post.nickname;
  card.querySelector('.avatar').textContent = Array.from(post.nickname)[0];
  card.querySelector('.author').href = sitePath(`?author=${encodeURIComponent(post.authorId)}`);
  card.querySelector('.cover-range').textContent = `${formatTime(post.start)}–${formatTime(post.start + CLIP_LENGTH)}`;
  const time = card.querySelector('time');
  if (post.createdAt != null) {
    const date = new Date(post.createdAt);
    time.dateTime = date.toISOString();
    time.textContent = dateLabel.format(date);
  } else time.hidden = true;
  card.querySelector('.cover').dataset.media = post.audioUrl ? 'audio' : 'youtube';

  const bookmark = card.querySelector('.bookmark');
  bookmark.dataset.id = post.id;
  setBookmark(bookmark, post.id);
  bookmark.addEventListener('click', () => requireProfile({ type: 'save', id: post.id }));
  const play = card.querySelector('.play-button');
  const playerHost = card.querySelector('.card-player');
  playerHost.id = `player-${post.id}`;
  play.setAttribute('aria-controls', playerHost.id);
  play.setAttribute('aria-expanded', 'false');
  play.addEventListener('click', () => {
    if (feedPlayer?.id === post.id) {
      closePlayback();
      return;
    }
    playTrack(post, {
      host: playerHost,
      onClose() {
        feedPlayer = undefined;
        play.setAttribute('aria-expanded', 'false');
        play.querySelector('span').textContent = 'ここから20秒聴く';
      },
    });
    feedPlayer = { id: post.id };
    play.setAttribute('aria-expanded', 'true');
    play.querySelector('span').textContent = 'プレイヤーを閉じる';
    playerHost.scrollIntoView({ block: 'nearest' });
  });
  return card;
}

async function toggleSave(id) {
  if (saving.has(id)) return;
  const remove = saved.has(id);
  saving.add(id);
  updateBookmarks();
  try {
    await request(`/api/saves/${encodeURIComponent(id)}`, remove ? 'DELETE' : 'PUT');
    if (remove) saved.delete(id);
    else saved.add(id);
    if (remove && view.type === 'saved') {
      const card = $('#cards').querySelector(`[data-id="${CSS.escape(id)}"]`);
      if (feedPlayer?.id === id) closePlayback();
      card?.remove();
      if (!$('#cards').childElementCount && !nextCursor) showEmpty('saved');
    }
    toast(remove ? '「あとで聴く」から解除しました。' : '「あとで聴く」に保存しました。');
  } catch (error) {
    toast(error.message);
  } finally {
    saving.delete(id);
    updateBookmarks();
  }
}

function returnPath(action) {
  const url = new URL(location.href);
  if (action.type !== 'account') url.searchParams.set('after', action.type);
  if (action.id) url.searchParams.set('track', action.id);
  return url.pathname + url.search;
}

function actionLink(label, href, primary) {
  const link = document.createElement('a');
  link.className = `button ${primary ? 'primary' : 'secondary'} full`;
  link.textContent = label;
  link.href = href;
  link.target = '_top';
  return link;
}

function authButton(label, primary, run) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `button ${primary ? 'primary' : 'secondary'} full`;
  button.textContent = label;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { await run(); }
    catch (error) {
      const messages = {
        'auth/popup-blocked': 'ブラウザでポップアップを許可してから、もう一度お試しください。',
        'auth/popup-closed-by-user': 'もう一度、Googleアカウントを選んでください。',
        'auth/unauthorized-domain': 'このサイトのドメインがFirebaseに登録されていません。',
      };
      $('#identity-description').textContent = messages[error.code] || 'ログイン処理でエラーが発生しました。';
    } finally { button.disabled = false; }
  });
  return button;
}

function showIdentity(action) {
  pendingAction = action;
  const title = $('#identity-title');
  const description = $('#identity-description');
  const actions = $('#identity-actions');
  const local = me?.local;
  actions.replaceChildren();
  nicknameForm.hidden = !me?.signedIn;
  authForm.hidden = true;
  showFormError(nicknameForm);
  if (me?.signedIn) {
    title.textContent = me.profile ? 'プロフィール' : 'ニックネームを設定';
    description.textContent = '投稿に表示する名前を入力してください。';
    $('#nickname').value = me.profile?.nickname || '';
    if (action.type === 'account') {
      if (me.standalone || googleMode) {
        actions.append(authButton('ログアウト', false, async () => {
          if (googleMode) await signOutFromGoogle();
          else await request('/api/auth/logout', 'POST');
          saved.clear();
          await initializeIdentity();
          identityDialog.close();
          navigate(sitePath());
        }));
      } else actions.append(actionLink('ログアウト', local ? '/local-auth?user=out' : '/signout-with-chatgpt?return_to=%2F', false));
    }
  } else {
    title.textContent = 'ログイン';
    description.textContent = '曲の投稿と「あとで聴く」を使うにはログインしてください。';
    const back = encodeURIComponent(returnPath(action));
    if (googleMode) {
      if (firebaseConfig) {
        actions.append(authButton('Googleでログイン', true, async () => {
          await signInWithGoogle();
          await finishSignIn();
        }));
      } else description.textContent = 'このサイトのGoogleログインを準備しています。';
    } else if (me?.standalone) {
      authForm.hidden = false;
      authForm.reset();
      setAuthMode(false);
    } else if (local) {
      description.textContent = 'ローカル確認用の利用者を選んでください。';
      actions.append(actionLink('テスト利用者 A', `/local-auth?user=a&return_to=${back}`, true),
        actionLink('テスト利用者 B', `/local-auth?user=b&return_to=${back}`, false));
    } else {
      actions.append(actionLink('ChatGPT でログイン', `/signin-with-chatgpt?return_to=${back}`, true));
    }
  }
  if (!identityDialog.open) identityDialog.showModal();
}

async function finishSignIn() {
  await initializeIdentity();
  loadView();
  if (!me.profile) return showIdentity(pendingAction);
  identityDialog.close();
  if (pendingAction) runAction(pendingAction);
}

function setAuthMode(create) {
  registering = create;
  $('#identity-title').textContent = create ? 'アカウントを作る' : 'ログイン';
  $('#identity-description').textContent = create ? '招待コードと12文字以上のパスワードで登録できます。' : 'CUE20 のアカウントでログインしてください。';
  $('#invite-label').hidden = !create;
  authForm.elements.invite.disabled = !create;
  authForm.elements.invite.required = create;
  authForm.elements.password.minLength = create ? 12 : 1;
  authForm.elements.password.autocomplete = create ? 'new-password' : 'current-password';
  authForm.querySelector('[type="submit"]').textContent = create ? 'アカウントを作る' : 'ログイン';
  $('#auth-switch').textContent = create ? 'ログイン画面に戻る' : '招待コードでアカウントを作る';
  showFormError(authForm);
}

$('#auth-switch').addEventListener('click', () => setAuthMode(!registering));
authForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = authForm.querySelector('[type="submit"]');
  button.disabled = true;
  showFormError(authForm);
  try {
    const data = Object.fromEntries(new FormData(authForm));
    await request(`/api/auth/${registering ? 'register' : 'login'}`, 'POST', data);
    authForm.reset();
    await finishSignIn();
  } catch (error) { showFormError(authForm, error.message); }
  finally { button.disabled = false; }
});

async function requireProfile(action) {
  await initialIdentity;
  if (action.type === 'account' || !me?.profile) showIdentity(action);
  else runAction(action);
}

function runAction(action) {
  if (action.type === 'compose') {
    closePlayback();
    if (!composeDialog.open) composeDialog.showModal();
  }
  if (action.type === 'save' && action.id) toggleSave(action.id);
  if (action.type === 'saved') loadView();
}

nicknameForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = nicknameForm.querySelector('button[type="submit"]');
  button.disabled = true;
  showFormError(nicknameForm);
  try {
    me.profile = await request('/api/profile', 'POST', { nickname: $('#nickname').value });
    $('#account-label').textContent = me.profile.nickname;
    identityDialog.close();
    if (pendingAction?.type === 'account') loadView();
    else if (pendingAction) runAction(pendingAction);
  } catch (error) {
    showFormError(nicknameForm, error.message);
  } finally {
    button.disabled = false;
  }
});

function readStart(id) {
  const start = parseTime(timeInput.value);
  if (start === null) throw new Error('開始位置を 1:12 のように入力してください。');
  if (id === knownDuration?.id && start + CLIP_LENGTH > knownDuration.seconds) {
    throw new Error('再生時間が20秒残る位置を選んでください。');
  }
  return start;
}

function showRange() {
  const start = parseTime(timeInput.value);
  $('#range').textContent = start === null ? '—' : `${formatTime(start)} 〜 ${formatTime(start + CLIP_LENGTH)}`;
}

function startPreview(clip) {
  showFormError(postForm);
  const videoId = youtubeId(mediaInput.value);
  const audioUrl = videoId ? null : audioSource(mediaInput.value);
  const id = videoId || audioUrl;
  if (!id) {
    showFormError(postForm, '音声ファイルの HTTPS URL または YouTube の URL を入力してください。');
    mediaInput.focus();
    return;
  }
  let start = 0;
  let lyrics;
  try {
    if (clip) start = readStart(id);
    lyrics = parseLyrics(postForm.elements.lyrics.value);
  } catch (error) {
    showFormError(postForm, error.message);
    return;
  }
  const draft = { audioUrl, videoId, title: postForm.elements.title.value, artist: postForm.elements.artist.value, start, lyrics };
  composePlayer = playTrack(draft, {
    host: $('#compose-player'), clip,
    onClose() { composePlayer = undefined; capture.hidden = true; capture.disabled = true; },
    onTime(time, duration) {
      if (duration > 0) knownDuration = { id, seconds: duration };
      capture.disabled = !Number.isFinite(time) || !duration;
    },
  });
  capture.hidden = clip;
  $('#compose-player').scrollIntoView({ block: 'nearest' });
}

capture.addEventListener('click', () => {
  const time = composePlayer?.getTime();
  if (!Number.isFinite(time) || time > MAX_START) return;
  timeInput.value = formatTime(time);
  showRange();
  toast(`${timeInput.value} を開始位置に設定しました。`);
});

postForm.addEventListener('submit', async event => {
  event.preventDefault();
  showFormError(postForm);
  const data = Object.fromEntries(new FormData(postForm));
  const button = postForm.querySelector('button[type="submit"]');
  try {
    const id = youtubeId(data.url) || audioSource(data.url);
    if (!id) throw new Error('音声ファイルの HTTPS URL または YouTube の URL を入力してください。');
    data.start = readStart(id);
    button.disabled = true;
    await request('/api/posts', 'POST', data);
    composeDialog.close();
    postForm.reset();
    knownDuration = undefined;
    showRange();
    navigate(sitePath());
    $('#feed-heading').scrollIntoView({ block: 'start' });
    toast('曲を投稿しました。');
  } catch (error) {
    showFormError(postForm, error.message);
  } finally {
    button.disabled = false;
  }
});

document.addEventListener('click', event => {
  const target = event.target;
  if (target.closest('[data-compose]')) requireProfile({ type: 'compose' });
  if (target.closest('[data-close]')) target.closest('dialog').close();
  const link = target.closest('a[data-nav], a.author, #back-home, .brand');
  if (link && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    navigate(link.getAttribute('href'));
  }
});
$('#account').addEventListener('click', () => requireProfile({ type: 'account' }));
$('#more').addEventListener('click', () => loadPage(nextCursor));
$('#pick-position').addEventListener('click', () => startPreview(false));
$('#preview').addEventListener('click', () => startPreview(true));
timeInput.addEventListener('input', showRange);
mediaInput.addEventListener('input', () => {
  if (composePlayer) closePlayback();
});
composeDialog.addEventListener('close', () => { if (composePlayer) closePlayback(); });
window.addEventListener('popstate', loadView);

const initialIdentity = initializeIdentity().catch(error => toast(error.message));
loadView();
const initialUrl = new URL(location.href);
const after = initialUrl.searchParams.get('after');
if (['compose', 'save', 'saved'].includes(after)) {
  const id = initialUrl.searchParams.get('track');
  initialUrl.searchParams.delete('after');
  initialUrl.searchParams.delete('track');
  history.replaceState(null, '', initialUrl);
  initialIdentity.then(() => {
    if (me?.signedIn && (after !== 'save' || /^[a-f\d-]{36}$/.test(id || ''))) {
      if (after !== 'save' || !saved.has(id)) requireProfile({ type: after, id });
    }
  });
}
