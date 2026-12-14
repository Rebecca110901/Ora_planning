/** OCR local: disponibil doar în aplicația web (PWA). Pe nativ, textul se lipește manual. */
export const ocrAvailable = false;
export async function recognizeText(_dataUrl: string, _onProgress?: (p: number) => void): Promise<string> {
  throw new Error('Citirea textului din fotografie nu e disponibilă aici. Lipește textul.');
}
export async function cropImage(_src: string, _box: { x: number; y: number; w: number; h: number }): Promise<string> {
  return _src;
}
