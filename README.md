# Ora Planning

*Your life, beautifully organized.* — Personal Life OS cu agentul Milo.

Stadiul cerințelor: [REQUIREMENTS.md](REQUIREMENTS.md).

## Structură
```
src/
  app/        ecrane (Expo Router): (tabs)/index=Today, planner, milo, life, insights; settings; module/[id]
  domain/     model de date și calcule deterministe (timp, DST, indicatori) — fără UI, fără AI
  data/       store local-first: commit atomic, versiuni, jurnal + undo; adaptoare IndexedDB / SQLite
  ui/         design system Editorial Warm Minimal (theme.ts = toate token-urile vizuale)
  ../docs/movement-schema.md = formatele de import și export Movement
```

## Comenzi
```bash
npm install
npx vitest run                 # teste domeniu + stocare
npx tsc --noEmit               # verificare tipuri
npx expo start --web           # dezvoltare în browser
npx expo export --platform web # build static în dist/
```

## Principii de implementare
- Calendarul, sumele, statusurile și calculele nu depind de text generat de AI.
- Orice modificare trece prin `store.commit` (atomic, cu jurnal și undo).
- Datele demo sunt marcate `isDemo` și nu se amestecă cu cele reale.
- Funcțiile neimplementate sunt afișate onest ca „în etapa X”, nu simulate.
