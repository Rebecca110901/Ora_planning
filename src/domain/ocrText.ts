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
