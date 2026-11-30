export const googleMode = true;
export const firebaseConfig = null;
export function sitePath(suffix = '') { return new URL('./', import.meta.url).pathname + suffix; }
