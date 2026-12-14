/**
 * Curățarea textului extras prin OCR: păstrează cuvintele și punctuația originale,
 * scoate doar întreruperile de rând ale paginii și despărțirile în silabe.
 */
export function cleanOcrText(raw: string): string {
  const t = raw
    .replace(/\r/g, '')
    .replace(/ş/g, 'ș').replace(/Ş/g, 'Ș').replace(/ţ/g, 'ț').replace(/Ţ/g, 'Ț') // sedilă → virgulă (forma corectă în română)
    .replace(/[­]/g, '-')
    .replace(/[ \t]+$/gm, '');
  const paragraphs = t.split(/\n\s*\n/);
  return paragraphs
    .map((p) => p
      .replace(/(\p{L})[-‐]\n\s*(\p{Ll})/gu, '$1$2') // ne-\nnorociți → nenorociți
      .replace(/\s*\n\s*/g, ' ')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/ ([,.;:!?…»”)])/g, '$1')
      .replace(/([«„(]) /g, '$1')
      .trim())
    .filter(Boolean)
    .join('\n\n');
}

/* ---------- Filtrarea zgomotului ---------- */

type Box = { x0: number; y0: number; x1: number; y1: number };
export type OcrWord = { text: string; confidence: number; bbox: Box };
export type OcrBlock = { confidence: number; paragraphs: { lines: { words: OcrWord[] }[] }[] };

/** Arată ca un cuvânt obișnuit: literă mare doar la început, apoi litere mici, cu punctuație în jur. */
const NORMAL_WORD = /^[„"«“(\-—–]*(\p{L}[\p{Ll}’'-]*|\d+[.,]?\d*)[.,;:!?…»”"’)\-—–]*$/u;
const HAS_ALNUM = /[\p{L}\d]/u;

function keepWord(w: OcrWord, medianH: number): boolean {
  const t = w.text.trim();
  if (!t || !HAS_ALNUM.test(t)) return /^[—–-]$/.test(t) && w.confidence >= 70; // liniuța de dialog
  if (/[|£€$¥§©®™@#^~_<>{}[\]\\]/.test(t)) return false;
  const h = w.bbox.y1 - w.bbox.y0;
  if (medianH > 0 && (h > medianH * 2.3 || h < medianH * 0.4)) return false; // umbre, marginea paginii, pete
  if (w.confidence < 45) return false;
  if (w.confidence < 75 && !NORMAL_WORD.test(t)) return false; // „VEL”, „GQ”, „eA” cu încredere mică
  return true;
}

/** Păstrează doar textul citit sigur; rândurile care sunt mai mult zgomot se scot de tot. */
export function textFromOcrBlocks(blocks: OcrBlock[]): string {
  const all = blocks.flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)));
  const hs = all.filter((w) => HAS_ALNUM.test(w.text) && w.confidence >= 60).map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
  const medianH = hs.length ? hs[Math.floor(hs.length / 2)] : 0;
  const paragraphs: string[] = [];
  for (const b of blocks) {
    if (b.confidence < 35) continue;
    for (const p of b.paragraphs) {
      const lines: string[] = [];
      for (const l of p.lines) {
        const words = l.words.filter((w) => w.text.trim());
        if (!words.length) continue;
        const ok = words.filter((w) => keepWord(w, medianH));
        // litere mari izolate („N”, „AT”) sunt aproape mereu bucăți din pagina vecină sau din ilustrații;
        // păstrăm doar cuvintele de o literă care încep o propoziție („O zi…”, „A fost…”, „I think…”)
        const kept = ok.filter((w, i) => {
          const core = w.text.replace(/[^\p{L}\d]/gu, '');
          if (core.length > 2 || core !== core.toUpperCase() || /\d/.test(core)) return true;
          const next = ok[i + 1]?.text ?? '';
          return /^[AEOIÎȘ]$/u.test(core) && /^\p{Ll}/u.test(next);
        });
        const letters = (ws: OcrWord[]) => ws.reduce((n, x) => n + (x.text.match(/[\p{L}\d]/gu)?.length ?? 0), 0);
        if (!kept.length || letters(kept) / Math.max(1, letters(words)) < 0.55) continue;
        lines.push(kept.map((w) => w.text.trim()).join(' '));
      }
      if (lines.length) paragraphs.push(lines.join('\n'));
    }
  }
  return cleanOcrText(paragraphs.join('\n\n'));
}
