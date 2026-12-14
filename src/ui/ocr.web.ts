/**
 * OCR local cu Tesseract (română + engleză), rulat pe telefon într-un worker.
 * Fișierele (motorul și limbile) vin de pe domeniul Ora și se păstrează în cache după prima folosire;
 * nicio imagine nu pleacă de pe telefon și nu se consumă credit Milo.
 */
import { type OcrBlock, textFromOcrBlocks } from '@/domain/ocrText';

export const ocrAvailable = true;

type Worker = { recognize: (img: string, o?: object, out?: object) => Promise<{ data: { text: string; blocks: OcrBlock[] | null } }>; terminate: () => Promise<unknown> };
let workerP: Promise<Worker> | null = null;
let progressCb: ((p: number) => void) | undefined;
let idle: ReturnType<typeof setTimeout> | null = null;

async function getWorker(): Promise<Worker> {
  if (!workerP) {
    workerP = (async () => {
      const T = await import('tesseract.js');
      const base = `${window.location.origin}/ocr`;
      const w = await T.createWorker(['ron', 'eng'], T.OEM.LSTM_ONLY, {
        workerPath: `${base}/worker.min.js`,
        corePath: base,
        langPath: `${base}/lang`,
        logger: (m: { status: string; progress: number }) => {
          if (m.status === 'recognizing text') progressCb?.(0.3 + m.progress * 0.7);
          else if (m.status.includes('loading')) progressCb?.(Math.min(0.3, m.progress * 0.3));
        },
      });
      await w.setParameters({ preserve_interword_spaces: '1' } as never);
      return w as unknown as Worker;
    })().catch((e) => { workerP = null; throw e; });
  }
  return workerP;
}

/** Pregătește imaginea: gri, contrast, mărită dacă e mică (Tesseract citește mai bine litere de ~30px). */
async function prepare(dataUrl: string): Promise<string> {
  const img = await load(dataUrl);
  const scale = Math.min(2.5, Math.max(1, 1800 / img.naturalWidth));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  const ctx = c.getContext('2d')!;
  ctx.filter = 'grayscale(1) contrast(1.35)';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Imaginea nu s-a putut deschide.')); i.src = src; });
}

/** Decupează zona aleasă (coordonate relative 0–1). */
export async function cropImage(src: string, box: { x: number; y: number; w: number; h: number }): Promise<string> {
  const img = await load(src);
  const sx = Math.round(box.x * img.naturalWidth), sy = Math.round(box.y * img.naturalHeight);
  const sw = Math.max(1, Math.round(box.w * img.naturalWidth)), sh = Math.max(1, Math.round(box.h * img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = sw; c.height = sh;
  c.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  return c.toDataURL('image/jpeg', 0.92);
}

export async function recognizeText(dataUrl: string, onProgress?: (p: number) => void): Promise<string> {
  if (idle) clearTimeout(idle);
  progressCb = onProgress;
  try {
    onProgress?.(0.02);
    const w = await getWorker();
    const { data } = await w.recognize(await prepare(dataUrl), {}, { blocks: true, text: true });
    const text = textFromOcrBlocks(data.blocks ?? []);
    if (!text) throw new Error('Nu am găsit text în zona aleasă. Încearcă o fotografie mai clară sau o decupare mai strânsă.');
    return text;
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Nu am găsit')) throw e;
    throw new Error('Nu am putut citi textul. Verifică conexiunea la prima folosire (se descarcă limbile, ~5 MB) și încearcă din nou.');
  } finally {
    progressCb = undefined;
    // eliberează memoria după 2 minute fără folosire
    idle = setTimeout(() => { const p = workerP; workerP = null; p?.then((w) => w.terminate()).catch(() => undefined); }, 120_000);
  }
}
