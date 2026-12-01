// Scrie dist/version.json cu identificatorul build-ului, ca aplicația să știe când există o versiune nouă.
import { writeFileSync } from 'node:fs';
const id = process.env.EXPO_PUBLIC_BUILD_ID || process.env.VERCEL_GIT_COMMIT_SHA || 'local';
writeFileSync('dist/version.json', JSON.stringify({ id, builtAt: new Date().toISOString() }));
console.log('version.json:', id);
