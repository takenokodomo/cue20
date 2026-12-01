export const googleMode = true;
export const firebaseConfig = {
  "apiKey": "AIzaSyCVOX85tUAdKct4wULeF6iwybqog1RusBk",
  "authDomain": "cue20-6f5ad.firebaseapp.com",
  "projectId": "cue20-6f5ad",
  "appId": "1:594878543641:web:8ed19d0cb5ed9365387788"
};
export function sitePath(suffix = '') { return new URL('./', import.meta.url).pathname + suffix; }
