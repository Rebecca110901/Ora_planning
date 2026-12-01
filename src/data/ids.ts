/** ID-uri stabile, sortabile aproximativ după timp (prefix timestamp + aleator). */
export function newId(): string {
  const t = Date.now().toString(36).padStart(9, '0');
  const bytes = new Uint8Array(10);
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  const r = Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
  return `${t}${r}`;
}
