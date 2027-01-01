/**
 * Atașamente pe web: fotografii (micșorate local la max. 1600 px), documente și înregistrări vocale.
 * Totul rămâne pe dispozitiv (IndexedDB), introdus explicit de tine — fără acces general la fișiere.
 */
export interface PickedFile { name: string; mime: string; size: number; dataUrl: string; kind: 'image' | 'audio' | 'file' }
export const attachmentsSupported = true;

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Fișierul nu a putut fi citit.'));
    r.readAsDataURL(blob);
  });
}

async function shrinkImage(file: File, maxW = 1600, maxH = 1600, quality = 0.82, keepAlpha = false): Promise<PickedFile> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Imaginea nu a putut fi deschisă.'));
      i.src = url;
    });
    const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    if (keepAlpha && file.type !== 'image/jpeg') {
      // decupajele pe fundal transparent rămân PNG (în JPEG, fundalul ar deveni negru)
      const px = ctx.getImageData(0, 0, c.width, c.height).data;
      let clear = false;
      for (let i = 3; i < px.length && !clear; i += 4) clear = px[i] < 250;
      if (clear) {
        const png = c.toDataURL('image/png');
        return { name: file.name.replace(/\.\w+$/, '') + '.png', mime: 'image/png', size: Math.round((png.length * 3) / 4), dataUrl: png, kind: 'image' };
      }
    }
    const dataUrl = c.toDataURL('image/jpeg', quality);
    return { name: file.name.replace(/\.\w+$/, '') + '.jpg', mime: 'image/jpeg', size: Math.round((dataUrl.length * 3) / 4), dataUrl, kind: 'image' };
  } finally {
    URL.revokeObjectURL(url);
  }
}


/**
 * Deschide selectorul de fișiere. Pe iPhone (mai ales din aplicația adăugată pe ecranul principal),
 * un <input> care nu e în pagină poate pierde evenimentul „change” după ce faci poza —
 * de aceea îl atașăm în document până primim fișierul (sau renunțarea).
 */
function chooseFile(accept: string, capture = false): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    if (capture) input.setAttribute('capture', 'environment');
    input.style.position = 'fixed';
    input.style.left = '-1000px';
    input.style.opacity = '0';
    input.style.width = '1px';
    input.style.height = '1px';
    document.body.appendChild(input);
    let done = false;
    const finish = (f: File | null) => {
      if (done) return;
      done = true;
      resolve(f);
      setTimeout(() => input.remove(), 0);
    };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    input.addEventListener('input', () => { if (input.files?.[0]) finish(input.files[0]); });
    input.addEventListener('cancel', () => finish(null));
    input.click();
  });
}

export async function pickFile(accept: string): Promise<PickedFile | null> {
  const f = await chooseFile(accept);
  if (!f) return null;
  if (f.type.startsWith('image/')) return shrinkImage(f);
  if (f.size > 6 * 1024 * 1024) throw new Error('Fișierul e prea mare (max. 6 MB).');
  return { name: f.name, mime: f.type || 'application/octet-stream', size: f.size, dataUrl: await readAsDataUrl(f), kind: f.type.startsWith('audio/') ? 'audio' : 'file' };
}

export function recorderSupported() {
  return typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;
}

export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const type = ['audio/mp4', 'audio/webm', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? '';
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start();
  const started = Date.now();
  const end = () => stream.getTracks().forEach((t) => t.stop());
  return {
    stop: () => new Promise<PickedFile | null>((resolve) => {
      rec.onstop = async () => {
        end();
        const blob = new Blob(chunks, { type: rec.mimeType || type || 'audio/mp4' });
        if (!blob.size) return resolve(null);
        const secs = Math.round((Date.now() - started) / 1000);
        const ext = blob.type.includes('webm') ? 'webm' : blob.type.includes('ogg') ? 'ogg' : 'm4a';
        resolve({ name: `Înregistrare ${secs}s.${ext}`, mime: blob.type, size: blob.size, dataUrl: await readAsDataUrl(blob), kind: 'audio' });
      };
      rec.stop();
    }),
    cancel: () => { try { rec.stop(); } catch { /* deja oprit */ } end(); },
  };
}

/** Descarcă un text ca fișier (export .md). */
export function downloadText(name: string, text: string, mime = 'text/markdown') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

/** Fotografia unui bon: lățime suficientă pentru text, bonurile lungi rămân lizibile. */
export async function pickReceiptImage(fromGallery = false): Promise<PickedFile | null> {
  const f = await chooseFile('image/*', !fromGallery);
  return f ? shrinkImage(f, 1100, 2800, 0.8) : null;
}

/** O fotografie micșorată local (produse: ~700 px, jurnal: ~1200 px). Rămâne pe dispozitiv. */
export async function pickImage(maxSide = 1200, capture = false, keepAlpha = false): Promise<PickedFile | null> {
  const f = await chooseFile('image/*', capture);
  return f ? shrinkImage(f, maxSide, maxSide, 0.8, keepAlpha) : null;
}
