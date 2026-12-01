import { MAX_START, audioSource, parseLyrics, youtubeId } from './shared.js?v=389605a46c0e';
import { lookupLyrics } from './lyrics-provider.js?v=389605a46c0e';

const sdk = 'https://www.gstatic.com/firebasejs/13.4.0';
const pageSize = 24;
const idPattern = /^[\w-]{1,128}$/;

async function loadFirebase() {
  return Promise.all([
    import(`${sdk}/firebase-app.js`), import(`${sdk}/firebase-auth.js`), import(`${sdk}/firebase-firestore.js`),
  ]);
}

function value(input, limit, label) {
  const text = typeof input === 'string' ? input.trim() : '';
  if (!text || text.length > limit) throw new Error(`${label}は${limit}文字以内で入力してください。`);
  return text;
}

function decodeLyrics(text) {
  try { return parseLyrics(text); } catch { return []; }
}

export async function createFirebaseApi(config, load = loadFirebase) {
  const [appSdk, authSdk, store] = await load();
  const app = appSdk.initializeApp(config);
  const auth = authSdk.getAuth(app);
  const db = store.getFirestore(app);
  const provider = new authSdk.GoogleAuthProvider();
  auth.languageCode = 'ja';
  provider.setCustomParameters({ prompt: 'select_account' });
  const profiles = store.collection(db, 'profiles');
  const posts = store.collection(db, 'posts');
  const saveRef = uid => store.collection(db, 'profiles', uid, 'saves');
  await auth.authStateReady();

  function userId() {
    const id = auth.currentUser?.uid;
    if (!id) throw new Error('Googleでログインしてください。');
    return id;
  }

  async function profile(id) {
    if (!id) return null;
    const snapshot = await store.getDoc(store.doc(profiles, id));
    return snapshot.exists() ? { id, nickname: snapshot.data().nickname } : null;
  }

  function pagination(sortBy, cursor, options = []) {
    const constraints = [...options, store.orderBy(sortBy, 'desc'), store.orderBy(store.documentId(), 'desc')];
    if (cursor) {
      const match = /^(\d+)\.(\d{1,9}):([\w-]{1,128})$/.exec(cursor);
      if (!match) throw new Error('一覧を最初から開いてください。');
      constraints.push(store.startAfter(new store.Timestamp(Number(match[1]), Number(match[2])), match[3]));
    }
    return [...constraints, store.limit(pageSize + 1)];
  }

  async function readPage(collection, sortBy, cursor, filters) {
    const { docs } = await store.getDocs(store.query(collection, ...pagination(sortBy, cursor, filters)));
    const sliced = docs.slice(0, pageSize);
    const last = sliced.at(-1);
    const stamp = last?.data()[sortBy];
    const next = docs.length > pageSize && stamp ? `${stamp.seconds}.${stamp.nanoseconds}:${last.id}` : null;
    return { docs: sliced, cursor: next };
  }

  async function decorate(docs) {
    const tracks = docs.map(doc => ({ ...doc.data(), id: doc.id }));
    const names = new Map(await Promise.all([...new Set(tracks.map(track => track.authorId))]
      .map(async id => [id, (await profile(id))?.nickname || '投稿者'])));
    return tracks.map(track => ({
      ...track, nickname: names.get(track.authorId), lyrics: decodeLyrics(track.lyrics),
      createdAt: track.createdAt?.toMillis() ?? null,
    }));
  }

  async function request(path, method, body) {
    const url = new URL(path, 'https://cue20.invalid');
    const params = url.searchParams;
    const route = url.pathname;
    if (method === 'GET' && route === '/api/me') {
      return { signedIn: Boolean(auth.currentUser), profile: await profile(auth.currentUser?.uid) };
    }
    if (method === 'GET' && route === '/api/feed') {
      const author = params.get('author');
      const filters = [];
      let nickname = null;
      if (author) {
        const authorProfile = idPattern.test(author) && await profile(author);
        if (!authorProfile) throw new Error('投稿者が見つかりません。');
        nickname = authorProfile.nickname;
        filters.push(store.where('authorId', '==', author));
      }
      const page = await readPage(posts, 'createdAt', params.get('cursor'), filters);
      return { items: await decorate(page.docs), cursor: page.cursor, nickname };
    }
    if (method === 'GET' && route === '/api/lyrics') {
      return lookupLyrics(value(params.get('title'), 100, '曲名'), value(params.get('artist'), 80, 'アーティスト名'),
        Number(params.get('start')), Number(params.get('duration')));
    }
    if (method === 'POST' && route === '/api/profile') {
      const id = userId();
      const nickname = value(body.nickname, 24, 'ニックネーム');
      await store.setDoc(store.doc(profiles, id), { nickname });
      return { id, nickname };
    }
    if (method === 'POST' && route === '/api/posts') {
      const authorId = userId();
      const videoId = youtubeId(body.url);
      const audioUrl = videoId ? null : audioSource(body.url);
      if (!videoId && !audioUrl) throw new Error('音声ファイルの HTTPS URL または YouTube の URL を入力してください。');
      const { start, lyrics = '' } = body;
      if (!Number.isInteger(start) || start < 0 || start > MAX_START) throw new Error('開始位置を確認してください。');
      parseLyrics(lyrics);
      const ref = await store.addDoc(posts, {
        authorId, videoId, audioUrl, start, lyrics, createdAt: store.serverTimestamp(),
        title: value(body.title, 100, '曲名'), artist: value(body.artist, 80, 'アーティスト名'), note: value(body.note, 200, 'おすすめのひとこと'),
      });
      return { id: ref.id };
    }
    if (method === 'GET' && route === '/api/saves') {
      const refs = saveRef(userId());
      if (params.get('ids') === '1') return (await store.getDocs(refs)).docs.map(doc => doc.id);
      const page = await readPage(refs, 'savedAt', params.get('cursor'));
      const tracks = await Promise.all(page.docs.map(save => store.getDoc(store.doc(posts, save.id))));
      return { items: await decorate(tracks.filter(track => track.exists())), cursor: page.cursor };
    }
    if (['PUT', 'DELETE'].includes(method) && route.startsWith('/api/saves/')) {
      const id = route.slice('/api/saves/'.length);
      if (!idPattern.test(id)) throw new Error('投稿が見つかりません。');
      const ref = store.doc(saveRef(userId()), id);
      if (method === 'PUT') await store.setDoc(ref, { savedAt: store.serverTimestamp() });
      else await store.deleteDoc(ref);
      return { saved: method === 'PUT' };
    }
    throw new Error('ページが見つかりません。');
  }

  return {
    request,
    signIn: () => authSdk.signInWithPopup(auth, provider),
    signOut: () => authSdk.signOut(auth),
  };
}
