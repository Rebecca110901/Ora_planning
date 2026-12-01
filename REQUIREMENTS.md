# Ora Planning — urmărirea cerințelor

Sursa de adevăr: `Ora_Planning_Master_Spec.md` v1.0. Statusuri: ✅ implementat · 🟡 parțial · ⏳ în așteptare · ⛔ blocat (motiv notat).
Nicio cerință nu este eliminată; cele neimplementate rămân aici până la livrare.

## Decizii luate (1 decembrie 2026)
| Decizie | Valoare |
|---|---|
| Platformă inițială | Aplicație web (PWA) pentru iPhone, scrisă în Expo/React Native → aceeași bază de cod devine nativă ulterior |
| Cont Apple Developer (99 USD/an) | Amânat. Fără el: fără integrări Apple native |
| Laptop | Windows → opțional Expo Go pentru test nativ |
| Backend | Supabase (plan gratuit), introdus odată cu sincronizarea |
| AI | Claude API prin backend; limită 10 USD/lună; Sonnet pentru conversație, Haiku pentru sarcini simple |
| Date ciclu | Criptare end-to-end (parolă știută doar de utilizatoare); restul: criptare standard |
| Limbă | Interfață în română; titlurile editoriale („Today.”, „My habits.”) în engleză |
| Estetică | Editorial Warm Minimal; se ajustează pe parcurs, centralizat în `src/ui/theme.ts` |
| Rafinare față de machetă | Timeline-ul Today va fi proporțional cu durata (spec cap. 4), deși macheta are rânduri egale |

## Etapa 0 — Fundament
| Cerință | Status | Note |
|---|---|---|
| Design tokens (culori, tipografie, spațiere) | ✅ | `src/ui/theme.ts`. `muted` închis la #6F6A5F pentru contrast AA (5.0:1) |
| Fonturi Cormorant Garamond + DM Sans | ✅ | Licență OFL; diacritice ș ț ă â î verificate în fișierele fontului; cifre lining activate |
| Navigare 5 taburi, Milo central | ✅ | Starea fiecărui tab se păstrează |
| Model de date (toate entitățile cap. 19) | ✅ | `src/domain/types.ts`; sume în subunități, date locale, versiuni, soft delete |
| Persistență locală reală | ✅ | IndexedDB (web), SQLite (nativ); verificat prin reîncărcare |
| Commit atomic, versiuni, idempotență | ✅ | Testat (eșec de salvare, conflict, cheie duplicată) |
| ActionLog + undo | ✅ | Undo refuză dacă înregistrarea s-a schimbat ulterior |
| Date demo separate | ✅ | Marcate `isDemo`; ștergere fără a atinge datele reale (testat) |
| Permisiuni autonomie C implicite | ✅ | Plăți și deadline extern: interzise; Cycle: acces AI refuzat implicit |
| Ritualuri implicite (Evening 22:00) | ✅ | Date doar; declanșarea vine în etapa 2 |
| Calcul fus orar / DST / luni 28–31 | ✅ | Testat pentru Europe/Bucharest |
| Indicatori Today (reuniune intervale) | ✅ | Testat cu suprapuneri și pauze protejate |
| Stări loading / error / empty | 🟡 | Loading și error la pornire; empty pe ecrane. Offline/sync: odată cu sincronizarea |
| Logo „ora.”, iconiță PWA, manifest | 🟡 | Iconiță provizorie ivory + logo dark; decizia finală e deschisă |
| Avatar Milo + expresii + Reduce Motion | 🟡 | Direcție vizuală, nu asset final; sincronizarea cu vocea vine ulterior |
| Autentificare | ⏳ | Odată cu Supabase (sincronizare) |
| Lint | ⛔ | Configurarea ESLint cere acces de rețea indisponibil aici; tipurile sunt verificate cu `tsc` |

## Etapa 1 — Planning core
| Cerință | Status |
|---|---|
| Today: timeline proporțional (30/60/120 = 1:2:4), goluri la scară, linia orei curente | ⏳ |
| Bottom sheet detalii/editare; swipe dreapta/stânga, long press + alternative prin butoane | ⏳ |
| Sarcini fără oră, grupare sarcini mici, start/pauză/stop, durată efectivă manuală | ⏳ |
| Planner Daily / Weekly / Monthly | ⏳ |
| Planner Agenda | 🟡 citește date reale, navigare săptămâni; fără editare |
| CRUD task/event, fix/flexibil, deadline separat de execuție | ⏳ |
| Recurențe + excepții | ⏳ |
| Conflicte vizibile, filtre, căutare | ⏳ |
| Notificări simple | ⏳ (web push necesită server — etapa 2) |

## Etapa 2 — Milo core
Chat real cu instrumente validate; confirmări înainte/după; autonomie C; memorie „What I know.”; replanificare; jurnal acțiuni; Morning Briefing 07:00 și Evening Review 22:00; centru de notificări; limită 10 USD/lună. — ⏳

## Etapa 3 — Organizare
Projects (Overview/Roadmap/Tasks/Resources/Budget, ponderi, sănătate proiect) · Goals (fără Vision Board) · Notes · Inbox/Brain Dump + „Organizează cu AI” · Habit Tracker (toate tipurile, tracker lunar, pauze) · Rutine · Căutare globală. — ⏳

## Etapa 4 — Viața zilnică
Finance (reguli transfer/credit/tichete/comun, obligații, prognoză) · My kitchen + Cookbook + inventar opțional · Shopping + shopping mode · Bonuri (OCR ca propunere, o singură tranzacție). — ⏳

## Etapa 5 — Personal wellbeing
Cycle (criptare E2E, predicții cu incertitudine, export, Face ID/WebAuthn pe web) · Insights complet · Weekly/Monthly/Quarterly. — ⏳

## Etapa 6 — Ecosistem
| Cerință | Status |
|---|---|
| Sincronizare iPhone ↔ iPad (Supabase) | ⏳ |
| Voce (dictare) | ⏳ (Web Speech pe Safari, de validat) |
| Apple Calendar, Reminders, Health, Siri & Shortcuts, Share Sheet, widget-uri, Live Activities | ⛔ necesită aplicație nativă + cont Apple Developer |
| Apple Maps (estimare deplasări) | ⏳ (posibil prin API web; de validat) |

## Etapa 7 — Validare
Teste end-to-end (scenariile din cap. 21), accesibilitate, securitate, performanță. — ⏳

## Excluderi (nu se implementează)
Vision Board · e-mail · Apple Files · conectare bancară (v1) · plăți executate de agent · colaborare multiutilizator · monetizare.

## Decizii încă deschise
Ora Monthly/Quarterly · iconița finală · slogan · disponibilitatea numelui · formulele scorurilor și predicțiilor · găzduirea web (Vercel sau Cloudflare Pages).
