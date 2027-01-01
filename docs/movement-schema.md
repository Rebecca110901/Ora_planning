# Movement — formate de import și export

Toate fișierele sunt JSON, UTF-8, și se tratează doar ca date: se copiază câmpurile cunoscute, verificate. Un fișier greșit nu modifică nimic.

## `ora.movement.exercise-library` (schemaVersion 1)
Import și export. `exercises[]`: `id` stabil (`a-z0-9-`), `name`, `nameRo`, `category` (`lower|upper|core|cardio|other`), `equipment`, `initialConfidence`, `muscles`, `setup`, `execution`, `commonMistakes`, `alternativeIds`, `loadMode`, `restSeconds {min,max}`, `settingsFields`, `illustration`, `sourceLinks` (doar https). `perSideDefault` marchează exercițiile unilaterale. Cu `mergeMode: "add_only_by_id"` (extensii) se adaugă doar id-urile lipsă; `alternativeIds` pot trimite la exerciții deja din aplicație. Exercițiile proprii au `custom: true` și id `custom-…`.
`illustration.asset` trebuie să fie una dintre resursele livrate în `assets/movement/illustrations/`; altfel exercițiul apare fără imagine.
`loadMode`: `machine_displayed_kg`, `cable_stack_kg`, `dumbbell_each_kg`, `single_dumbbell_kg`, `total_kg`, `plate_total_kg` (discurile adăugate, total, fără sanie sau bară), `bodyweight_reps`, `bodyweight_hold`, `cardio_time`.

## `ora.movement.program` (schemaVersion 1)
Import și export. `weeks[].sessions[]` cu `id` unic, `code`, `dayOffset` (0–6), `required`, `estimatedMinutes [min,max]`, `warmup`, `items`, `cooldown`. Un element are `exerciseId` din bibliotecă și una dintre: `repsMin/repsMax`, `holdSecondsMin/Max`, `minutes` sau `minutesMin/Max`. Data unei sesiuni = prima zi + `(week − 1) × 7 + dayOffset`. Sesiunile editate apar în export cu modificările lor.
Reimportul cu același `id` actualizează șablonul; sesiunile făcute sau editate rămân.

## `ora.movement.history` (schemaVersion 1)
Doar export: `locations`, `machineProfiles` (fără fotografii, cu `hasPhoto`), `confidence`, `templates`, `plannedSessions`, `workouts` (instantanee cu seriile efective), `challenges`. Fotografiile și măsurătorile corporale nu se exportă.

## Id-uri
Sesiune: `<program>/<sesiune>`. Activitate în agendă: `mv-<program>/<sesiune>`.
Serie comparabilă de greutăți: `exerciseId | locationId | machineProfileId | loadMode`.

## Ilustrații
Fișierele primite conțineau fiecare planșa întreagă. Aici e păstrată doar zona afișată, recomprimată fără pierderi (pixelii vizibili sunt identici).
