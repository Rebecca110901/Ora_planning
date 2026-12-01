/** Varianta nativă: codul de acces în stocarea locală a aplicației (nu se sincronizează). */
import Storage from 'expo-sqlite/kv-store';
const KEY = 'ora.milo.code';
export function getAccessCode(): string | null {
  return Storage.getItemSync(KEY);
}
export function setAccessCode(code: string | null) {
  if (code) Storage.setItemSync(KEY, code);
  else Storage.removeItemSync(KEY);
}
