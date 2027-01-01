# Format JSON pentru proiecte (`ora_project`, versiunea 1)

Import: My projects › + › „Importă dintr-un fișier JSON” (proiect nou sau completarea unuia cu același nume) ori, din proiect, ··· › „Completează din fișier JSON”.
Export: din proiect, ··· › „Exportă ca JSON”. Un model completat se descarcă din foaia de import (`TEMPLATE` în `src/domain/projectFile.ts`).

```json
{
  "kind": "ora_project",
  "schemaVersion": 1,
  "project": {
    "title": "Nunta",
    "description": "opțional",
    "deadline": "2027-09-11",
    "groups": [{ "title": "Invitați", "tasks": ["Lista de invitați", { "title": "Invitații", "priority": "high" }] }],
    "tasks": ["O sarcină fără grup"],
    "notes": [{ "title": "Idei", "text": "…" }],
    "links": [{ "title": "Inspirație", "url": "https://…" }],
    "budget": { "total": 50000, "items": [{ "title": "Fotograf", "category": "Furnizori", "estimated": 3000, "payments": [{ "amount": 1000, "date": "2027-01-20" }], "dueDate": "2027-09-01", "notes": "…" }] }
  }
}
```

Singurul câmp obligatoriu este `title`. O sarcină poate fi un text sau un obiect cu: `title`, `description`, `priority` (`low`, `medium`, `high`), `done`, `estimatedMinutes` (5–1440), `deadline` (termen), `plannedDate` și `plannedTime` (ziua și ora din Planner), `subtasks` (texte sau `{ "title", "done" }`), `group` (doar în lista `tasks`). `id` e opțional oriunde și ajută la reimport.

Datele sunt `AAAA-LL-ZZ`, orele `HH:MM`, sumele în lei. La o cheltuială, `estimated` e suma întreagă; avansurile stau în `payments` (sau totalul în `paid`, nu amândouă).

Reguli la import:
- nimic nu se salvează înainte de confirmare; totul se scrie într-o singură acțiune, care se poate anula;
- potrivirea se face după `id`, apoi după nume (fără diacritice și majuscule), deci reimportul nu dublează;
- câmpurile goale se completează; valorile diferite se înlocuiesc doar cu acord explicit; sarcinile finalizate nu se ating;
- `plannedDate` ajunge în Planner doar dacă se bifează asta în previzualizare;
- fotografiile și documentele nu intră în export.
