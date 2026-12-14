/** Decuparea e disponibilă doar pe web (PWA); pe nativ se folosește imaginea întreagă. */
export type CropBox = { x: number; y: number; w: number; h: number };
export function ImageCropper(_: { src: string; box: CropBox; onChange: (b: CropBox) => void }) {
  return null;
}
