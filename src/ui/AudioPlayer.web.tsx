/** Redare audio nativă a browserului (înregistrările vocale din notițe). */
export function AudioPlayer({ src, name }: { src: string; name: string }) {
  return <audio controls src={src} aria-label={name} style={{ width: '100%', height: 40 }} />;
}
/** Deschide/descarcă un atașament. */
export function openDataUrl(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}
