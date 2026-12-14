// Copiază fișierele OCR (Tesseract, rulează local pe telefon) în public/ocr, ca să fie servite de pe domeniul Ora.
import { cpSync, mkdirSync } from 'node:fs';
const out = 'public/ocr';
mkdirSync(`${out}/lang`, { recursive: true });
cpSync('node_modules/tesseract.js/dist/worker.min.js', `${out}/worker.min.js`);
for (const v of ['', '-simd', '-relaxedsimd']) cpSync(`node_modules/tesseract.js-core/tesseract-core${v}-lstm.wasm.js`, `${out}/tesseract-core${v}-lstm.wasm.js`);
for (const l of ['ron', 'eng']) cpSync(`node_modules/@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`, `${out}/lang/${l}.traineddata.gz`);
console.log('OCR files copied');
