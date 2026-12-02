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

async function shrinkImage(file: File, maxW = 1600, maxH = 1600, quality = 0.82): Promise<PickedFile> {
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
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/jpeg', quality);
    return { name: file.name.replace(/\.\w+$/, '') + '.jpg', mime: 'image/jpeg', size: Math.round((dataUrl.length * 3) / 4), dataUrl, kind: 'image' };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function pickFile(accept: string): Promise<PickedFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      try {
        if (f.type.startsWith('image/')) return resolve(await shrinkImage(f));
        if (f.size > 6 * 1024 * 1024) throw new Error('Fișierul e prea mare (max. 6 MB).');
        resolve({ name: f.name, mime: f.type || 'application/octet-stream', size: f.size, dataUrl: await readAsDataUrl(f), kind: f.type.startsWith('audio/') ? 'audio' : 'file' });
      } catch (e) {
        reject(e);
      }
    };
    input.click();
  });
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
export function downloadText(name: string, text: string) {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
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
export function pickReceiptImage(): Promise<PickedFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      try {
        resolve(await shrinkImage(f, 1100, 2800, 0.8));
      } catch (e) {
        reject(e);
      }
    };
    input.click();
  });
}

/** O fotografie micșorată local (produse: ~700 px, jurnal: ~1200 px). Rămâne pe dispozitiv. */
export function pickImage(maxSide = 1200, capture = false): Promise<PickedFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (capture) input.setAttribute('capture', 'environment');
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      try {
        resolve(await shrinkImage(f, maxSide, maxSide, 0.8));
      } catch (e) {
        reject(e);
      }
    };
    input.click();
  });
}
