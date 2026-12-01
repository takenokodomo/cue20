import { firebaseConfig, googleMode } from './site-config.js?v=389605a46c0e';

let driver;
let initialization;

function connect() {
  if (!firebaseConfig) throw new Error('Googleログインと共有データの設定を準備しています。');
  initialization ||= import('./firebase-api.js?v=389605a46c0e').then(async ({ createFirebaseApi }) => {
    driver = await createFirebaseApi(firebaseConfig);
    return driver;
  }).catch(error => {
    initialization = undefined;
    throw error;
  });
  return initialization;
}

export async function request(path, method = 'GET', data, signal) {
  if (googleMode) {
    if (path === '/api/me' && !firebaseConfig) return { signedIn: false, profile: null };
    const api = await connect();
    signal?.throwIfAborted();
    return api.request(path, method, data);
  }
  const response = await fetch(path, {
    method, signal,
    ...(data ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}),
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('接続を確認して、もう一度お試しください。');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '操作に失敗しました。');
  return result;
}

export function signInWithGoogle() {
  if (!driver) throw new Error('Googleログインの設定を確認してください。');
  return driver.signIn();
}

export function signOutFromGoogle() {
  return driver.signOut();
}
