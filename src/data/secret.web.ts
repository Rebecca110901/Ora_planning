/** Codul de acces pentru Milo, păstrat doar pe acest dispozitiv (nu se sincronizează). */
const KEY = 'ora.milo.code';
export function getAccessCode(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
export function setAccessCode(code: string | null) {
  try {
    if (code) window.localStorage.setItem(KEY, code);
    else window.localStorage.removeItem(KEY);
  } catch {
    // stocare indisponibilă: codul rămâne doar pentru sesiunea curentă
  }
}
