import { expect, it } from 'vitest';
import { parsePageQuote } from './pageQuote';

it('curăță textul citit de pe pagină', () => {
  const q = parsePageQuote('Iată: {"text": "„Nu ne naștem toți la fel de ne-\\nnorociți; unii au noroc\\nla carte.”", "page": "112", "marked": true}');
  expect(q).toEqual({ text: 'Nu ne naștem toți la fel de nenorociți; unii au noroc la carte.', page: 112, marked: true });
  expect(parsePageQuote('{"text":"Ceva","page":null}').page).toBeNull();
  expect(() => parsePageQuote('nu pot')).toThrow();
});
