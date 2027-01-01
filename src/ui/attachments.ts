/** Atașamente: pe aplicația nativă vin în etapa 6 (aici doar semnăturile). */
export interface PickedFile { name: string; mime: string; size: number; dataUrl: string; kind: 'image' | 'audio' | 'file' }
export const attachmentsSupported = false;
export async function pickFile(_accept: string): Promise<PickedFile | null> {
  return null;
}
export function recorderSupported() {
  return false;
}
export async function startRecording(): Promise<{ stop: () => Promise<PickedFile | null>; cancel: () => void }> {
  throw new Error('Înregistrarea vocală vine cu aplicația nativă.');
}
export function downloadText(_name: string, _text: string, _mime?: string) {
  return false;
}
export async function pickReceiptImage(_fromGallery = false): Promise<PickedFile | null> {
  return null;
}
export async function pickImage(_maxSide = 1200, _capture = false, _keepAlpha = false): Promise<PickedFile | null> {
  return null;
}
