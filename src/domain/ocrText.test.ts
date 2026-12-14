import { expect, it } from 'vitest';
import { cleanOcrText } from './ocrText';

it('scoate rândurile paginii, păstrează punctuația și paragrafele', () => {
  const raw = 'Nu ne naştem toţi la fel de ne-\nnorociţi ; unii au noroc\nla carte.\n\n„Al doilea paragraf\nrămâne separat.”  \n';
  expect(cleanOcrText(raw)).toBe('Nu ne naștem toți la fel de nenorociți; unii au noroc la carte.\n\n„Al doilea paragraf rămâne separat.”');
});
it('nu unește cuvinte compuse cu cratimă urmate de majusculă', () => {
  expect(cleanOcrText('Saint-\nExupéry scria')).toBe('Saint- Exupéry scria');
  expect(cleanOcrText('It was the best of times,\nit was the worst of times.')).toBe('It was the best of times, it was the worst of times.');
});

it('scoate zgomotul citit greșit (margini, umbre, simboluri)', async () => {
  const { textFromOcrBlocks } = await import('./ocrText');
  const w = (text: string, confidence: number, h = 30) => ({ text, confidence, bbox: { x0: 0, y0: 0, x1: 10, y1: h } });
  const blocks = [{ confidence: 70, paragraphs: [{ lines: [
    { words: [w('-', 20), w('a', 30), w('VEL', 40), w('GQ', 35), w('|', 50), w('astea,', 88), w('Marfil', 92), w('Cortés', 90)] },
    { words: [w('încă', 95), w('era', 96), w('în', 94), w('stare', 95), w('să', 93), w('zâmbească.', 91)] },
    { words: [w('ur', 30), w('A', 40), w('2', 30), w('x', 25), w('XA', 30), w('w', 20), w('A', 30), w('|', 40), w('Faw', 35), w('eA', 30), w('£', 20), w('era', 90)] },
    { words: [w('O', 92), w('zi', 95), w('N', 90), w('ca', 94), w('oricare.', 90), w('Ii', 80, 95), w('AT', 88)] },
  ] }] }];
  expect(textFromOcrBlocks(blocks)).toBe('astea, Marfil Cortés încă era în stare să zâmbească. O zi ca oricare.');
});
