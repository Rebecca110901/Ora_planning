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
