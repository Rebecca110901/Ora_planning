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
| AI | Claude API prin backend; limită 5 USD/lună (editabilă în Setări), credit preplătit 5 USD fără reîncărcare automată; Sonnet pentru conversație, Haiku pentru sarcini simple |
| Date ciclu | Fără blocare separată (fără PIN/criptare suplimentară, decizie etapa 5); date sensibile: excluse din Milo implicit, din căutare, Insights și rapoarte; ștergere completă inclusiv din istoric |
| Fereastră fertilă | Oprită implicit, se poate activa |
| Iconiță | Wordmark „ora.” în serif italic (Cormorant Garamond) pe fundal alb |
| Monthly / Quarterly | Prima zi, 09:00, despre luna/trimestrul încheiat; în prima zi a trimestrului, o singură notificare combinată |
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
| Cerință | Status | Note |
|---|---|---|
| Today: timeline proporțional (30/60/120 = 1:2:4), goluri la scară | ✅ | Testat automat; blocurile scurte păstrează scara, zona de atingere se extinde la 44 px |
| Linia orei curente | ✅ | |
| Autoscroll la ora curentă | ⏳ | Opțional în spec |
| Bottom sheet: titlu, zi, oră, durată, categorie, prioritate, fix/flexibil, termen, descriere | ✅ | |
| Checklist, legături proiect/obiectiv, reminder în bottom sheet | ⏳ | Odată cu modulele respective (etapele 2–3) |
| Finalizare / redeschidere / amânare / ștergere prin butoane + „Anulează” | ✅ | Undo din mesajul de confirmare |
| Swipe dreapta (finalizat), swipe stânga (amânare), long press (mutare) | ✅ | Plus acțiuni VoiceOver și butoane în bottom sheet; mutare: ±15/30/60 min, primul interval liber, mâine, oră aleasă |
| Sarcini fără oră, marcate separat | ✅ | Cu bifă rapidă |
| Gruparea sarcinilor mici într-un bloc comun | ⏳ | |
| Start / pauză / stop + durată efectivă manuală | ✅ | Cronometru salvat în store (supraviețuiește închiderii); un singur cronometru activ; durată necunoscută ≠ zero |
| Eveniment vs sarcină (evenimentul nu se bifează) | ✅ | Testat |
| Fix vs flexibil (fixele nu se amână automat) | ✅ | Testat |
| Termen-limită separat de execuție, neschimbat la replanificare | ✅ | Testat |
| Conflicte vizibile (Today, Weekly, Monthly, mesajul zilei) | ✅ | Testat |
| Parallel Activities: integrate (nested), stivuite (în paralel), conflict păstrat; „A little overlap.” la adăugare/mutare/editare; relația memorată (doar ziua / toate aparițiile viitoare); Milo (parallel_with, set_overlap); timpul ocupat nu se dublează | ✅ | Testat (parallel.test, parallelTools.test) |
| Restanțe marcate | ✅ | |
| Planner Daily (navigare zile, zi trecută marcată) | ✅ | Același component ca Today |
| Planner Agenda | ✅ | |
| Planner Weekly (grilă orară, blocuri proporționale, atingere pe oră = adăugare) | ✅ | Pe iPhone: derulare orizontală |
| Planner Monthly (marcaje, termene, conflicte, detaliile zilei selectate) | ✅ | |
| Sincronizare între perspective | ✅ | O singură sursă de date |
| Recurențe + excepții (o apariție vs toate) | ✅ | Zilnic, zile lucrătoare, săptămânal pe zile, lunar, dată de final; „doar această zi” / „toată seria”; corecte la DST (testat) |
| Filtre pe categorii | ✅ | În toate perspectivele Planner |
| Filtre pe proiecte, căutare globală | 🟡 | Căutarea globală ✅ (etapa 3); filtrul pe proiecte în Planner — încă de făcut |
| Categorii editabile (nume, culoare, ordine, ascundere, adăugare) | ✅ | Setări › Categorii |
| Mesaj „Versiune nouă disponibilă” | ✅ | Verificare la 5 minute și la revenirea în aplicație |
| Notificări simple | ⏳ | Web push necesită server (etapa 2) |

## Etapa 2 — Milo core
| Cerință | Status | Note |
|---|---|---|
| Server securizat pentru AI (cheia doar pe server, cod de acces, fără logare de conținut) | ✅ | `api/milo.ts` (Vercel); limită de cost și în Anthropic Console |
| Chat real (nu răspunsuri predefinite), istoric persistent | ✅ | Claude Sonnet 5.5; ultimele 6 schimburi trimise ca istoric |
| Acțiuni prin instrumente validate (nu scriere directă) | ✅ | get_day, find_free_slot, create_task, create_recurring, move_task, update_task, complete_task, postpone_task, delete_task |
| Autonomie C: automat / cu informare / cu confirmare / interzis | ✅ | Testat: suprapuneri, fixe, ștergeri, termen, amânări repetate cer confirmare; termen extern și plăți interzise |
| Carduri de confirmare (Confirm / Nu), refuzul păstrează datele | ✅ | Reexecutare cu validare la confirmare |
| Jurnal acțiuni + undo pentru acțiunile lui Milo | ✅ | „Anulează” per mesaj și din mesajul de confirmare |
| Confirmă doar după succes; erorile nu pretind succes | ✅ | Testat cu model simulat |
| Context minim (data, categorii, 7 zile), conținutul = date, nu instrucțiuni | ✅ | Ciclul exclus complet |
| Cost vizibil + limită lunară în aplicație (10 USD) | ✅ | Plus limita din Anthropic Console |
| Funcțiile manuale merg fără AI / offline | ✅ | |
| Memorie structurată (permanentă/dinamică/temporară/învățată; declarat/observat/dedus; încredere; expirare; înlocuire) | ✅ | Instrumente remember/forget; testat |
| Ecran „What I know.”: sursă, dată, corectare, dezactivare, ștergere, adăugare | ✅ | Din Milo („Ce știu”) și din Setări |
| Date sensibile doar cu acord; suprimare după „uită asta” | ✅ | Istoricul vechi nu mai e trimis modelului după ștergere |
| Morning Briefing 07:00 / Evening Review 22:00 generate de Milo | ✅ | În cardul Today, o dată pe zi, cu modelul economic; fără AI → rezumat din date. Notificările push necesită Supabase |
| Notificări push (aplicația închisă) | ✅ | Web Push din aplicația de pe ecranul principal (iOS 16.4+); plan trimis serverului, livrat în fiecare minut de Supabase pg_cron |
| Reguli: obișnuite la oră; importante înainte/început/follow-up; evenimente cu 15 min înainte; recurente reminder simplu; ore de liniște | ✅ | Testat |
| Finalizarea/mutarea anulează notificările vechi | ✅ | Planul netrimis e înlocuit integral la fiecare schimbare |
| Centru de notificări (citit/necitit, programate, setări ritualuri) | ✅ | Clopoțelul de pe Today, cu marcaj pentru noi |
| Inițiativă proactivă: zi prea plină, amânări repetate, termene fără timp rezervat; max 3/zi; dezactivabilă | ✅ | Deschide conversația cu Milo cu întrebarea pregătită |
| Acțiuni rapide din notificare (Încep acum, +15 min…) | ⛔ | iOS nu le suportă pentru aplicațiile web; vin cu aplicația nativă |
| Widget-uri, Live Activities | ⛔ | Aplicație nativă (etapa 6) |
| Conversații dedicate (proiecte, finanțe, meniu) | ⏳ | Odată cu modulele respective |
| Voce | 🟡 | Dictarea din tastatura iPhone funcționează; conversația vocală — etapa 6 |

## Etapa 3 — Organizare ✅
### Partea 1 — Projects + Goals
| Cerință | Status | Note |
|---|---|---|
| My projects.: active / termen apropiat / finalizate; listă cu status, termen, progres, următor pas, semnal de risc; arhivă | ✅ | |
| Detaliu: Overview, Roadmap, Tasks, Resources, Budget (opțional) | ✅ | Resurse: linkuri și notițe; fotografii/documente odată cu atașamentele din Notes |
| Progres după efort (durata estimată), nu după bife; ponderi explicite, editabile; formula afișată | ✅ | Testat: schimbarea ponderii recalculează |
| Sănătate: planificat vs efectiv, capacitate reală până la termen (din program), ritm necesar, ipoteze; „fără date” când lipsesc | ✅ | Plan imposibil → avertizare + opțiuni |
| Dependențe (sarcini și etape), fără cicluri; sarcina blocată nu se programează înaintea dependenței | ✅ | Manual: avertizare + „Programează oricum”; Milo: refuzat |
| Finalizarea din Today actualizează proiectul și obiectivul | ✅ | Totul e calculat la citire, nu copiat |
| Buget: buget, cheltuit, rezervat, rămas | 🟡 | Evidență manuală; legătura cu tranzacțiile — etapa 4 |
| My goals.: perioadă, total/în desfășurare/realizate, pe categorii; Vision Board exclus | ✅ | |
| Măsuri: procent (din proiecte/sarcini cu ponderi sau manual), economii, etape, frecvență, calitativ (fără procent) | ✅ | Economiile automat din Finance — etapa 4; frecvența din obiceiuri — partea 2 |
| O sarcină poate contribui la mai multe obiective; ștergerea legăturii nu șterge proiectul | ✅ | Legare din detaliile activității |
| Revizuiri (intenție vs rezultat); realizat / pauză / arhivă / abandon asumat cu notă | ✅ | |
| Milo: get_project, create_project_plan (etape + sarcini + efort, cu verificare de capacitate), add_project_task, update_project, get_goal, create_goal, update_goal | ✅ | Termene, ținte, statusuri și planuri cer confirmare; acces per modul respectat |
| Reflecție Milo pe obiective | 🟡 | Buton care deschide conversația cu întrebarea pregătită; reflecțiile lunare/trimestriale automate — cu Weekly/Monthly Reset |
| Conversație dedicată proiectului | 🟡 | „Discută cu Milo” deschide chatul principal cu proiectul menționat; Milo are contextul prin get_project |

### Partea 2 — My habits + rutine
| Cerință | Status | Note |
|---|---|---|
| My habits.: data (cu navigare pentru corecturi), inel zilnic realizate/datorate, listă cu interacțiune pe tip | ✅ | Ex. +250 ml, +5 min, bifă, „Zi fără” / „Am alunecat” |
| Tipuri: bifare, cantitate, durată, de N ori/săptămână, limitare, renunțare, rutină | ✅ | Culoare, simbol, țintă, unitate, frecvență, remindere, obiectiv |
| Săptămânalul nu e eșec zilnic; limitare/renunțare: succesul se confirmă; neînregistrat ≠ zero ≠ succes | ✅ | Testat |
| Tracker lunar cu legendă (realizat, parțial, nerealizat, neînregistrat, pauză, viitor), zile reale, zi editabilă | ✅ | |
| Statistici: consecvență, serie, cea mai bună, total, evoluție pe 8 săptămâni cu linie de țintă, explicația calculului | ✅ | Numitorul exclude zilele neprogramate, pauzele și zilele fără date |
| Pauze (concediu, boală) fără penalizare și fără ruperea seriei | ✅ | |
| Rutine: pași cu durată, ordine, checklist, progres, total; în planner ca un singur bloc, pașii se deschid la atingere | ✅ | Din Today/Planner sau din My habits |
| Finalizarea rutinei actualizează obiceiurile legate fără dublare (și invers la debifare) | ✅ | Testat |
| Remindere simple (inclusiv mai multe pe zi), fără reminder dacă e deja realizat sau pe pauză | ✅ | Prin notificările push existente |
| Obiceiuri → obiective (consecvența la procent, zilele reușite la frecvență) | ✅ | |
| Milo: get_habits, log_habit, create_habit, create_routine | ✅ | Crearea cere confirmare; înregistrarea doar pentru azi/trecut |
| Recomandări de schimbare a orei/țintei bazate pe date | 🟡 | Milo are datele (get_habits) și le poate propune în conversație; schimbarea doar cu acordul ei |
### Partea 3 — Notes + Inbox + căutare globală
| Cerință | Status | Note |
|---|---|---|
| My notes.: căutare, etichete, fixate, recente, arhivă; titlu, fragment, dată, legătură proiect/obiectiv | ✅ | |
| Editor: text formatat (titlu, listă, îngroșat), checklist, etichete, linkuri în text, salvare automată | ✅ | Formatare simplă prin bara de instrumente |
| Atașamente introduse explicit: fotografii (micșorate local), documente, înregistrări vocale | ✅ | Rămân pe telefon (IndexedDB), max. 6 MB; fără acces general la fișiere |
| Export (.md), arhivare, ștergere; notițele nu devin sarcini și nu dau alerte | ✅ | |
| Inbox: captură rapidă scrisă/dictată și din conversație (Milo: add_to_inbox) | ✅ | Dictarea prin tastatura iPhone |
| „Organizează cu AI”: destinație, dată propusă, bifă pe fiecare; editare; dorință ≠ angajament; termen ≠ zi de execuție | ✅ | Implicit sunt bifate doar angajamentele |
| 3 din 5 bifate → doar 3 entități; restul rămân în Inbox; undo dintr-o atingere | ✅ | Testat cu exemplul din specificație |
| Destinații: Planner, obligație cu termen, Shopping, notiță/idee, proiect, obiectiv în curs de definire | ✅ | Produsele se păstrează pentru modulul Shopping (etapa 4) |
| Căutare globală lexicală (fără diacritice) cu sursa și link la înregistrare; date sensibile excluse | ✅ | Notițe, planner, proiecte, obiective, obiceiuri, Inbox, conversații, memorie, Shopping |
| Milo: search_data (răspunde doar din rezultate, cu sursa), create_note, add_to_inbox | ✅ | Acces per modul respectat |
| Căutare semantică | ⏳ | Opțională în spec; lexicala acoperă cazurile curente |
| Triere Inbox în Weekly Reset | ⏳ | Cu Weekly Reset complet (etapa 5) |

## Etapa 4 — Viața zilnică ✅
Decizii (1 dec. 2026): bonurile citite cu AI (propunere verificabilă); fără perspectivă de cuplu deocamdată; fără import de extras — doar manual.

### Partea 1 — Finance
| Cerință | Status | Note |
|---|---|---|
| Overview: disponibil, rămas după obligații (estimare), venituri/cheltuieli, donut pe categorii, plăți apropiate, recente | ✅ | Valorile reale separate de estimări |
| Conturi: numerar, cont curent, card debit, card credit, tichete, economii; sold manual + reconciliere | ✅ | Ajustarea de reconciliere nu e venit/cheltuială |
| Tranzacții: venit, cheltuială, transfer, rambursare legată de cheltuială | ✅ | Căutare, filtre, editare, ștergere |
| Reguli: transferurile, retragerea de numerar și plata cardului de credit nu sunt cheltuieli; tichetele separate | ✅ | Testat |
| Bugete lunare pe categorii; aproape depășit/depășit; obligațiile planificate separat; copiere din luna trecută | ✅ | Schimbarea de către Milo cere confirmare |
| Obligații (facturi, abonamente, rate) și venituri așteptate, recurente; „Plătit” = o singură tranzacție, următoarea scadență, reminder oprit | ✅ | Plata dublă blocată; ștergerea plății redeschide obligația |
| Economii: contribuții explicite (transfer, nu cheltuială), progres | ✅ | |
| Previziune 3 luni marcată ca estimare, cu ipotezele afișate; rapoarte 6 luni și comparație lunară | ✅ | |
| Notificări: scadențe (cu o zi înainte și în ziua respectivă), buget aproape depășit | ✅ | Dezactivabile prin inițiativa proactivă (finanțe) |
| Milo: get_finance, add_transaction (doar ce a plătit efectiv), add_obligation, settle_obligation, set_budget | ✅ | Obligațiile, plățile și bugetele cer confirmare |
| Categorii financiare editabile | 🟡 | Setul implicit e creat; ecranul de editare — odată cu Shopping |
| Perspectivă de cuplu, import extras | ⛔ | Amânate prin decizia ta; se pot adăuga fără pierderi de date |
| Pregătirea bugetului înainte de salariu (notificare) | ⏳ | |

### Partea 2 — Shopping + bonuri
| Cerință | Status | Note |
|---|---|---|
| Liste multiple (magazin/scop), categorii de raion ghicite automat, cantități, unități, note, sursă | ✅ | Sursa: manual, rețetă, meniu, conversație |
| Agregare: același produs cu unități compatibile se însumează (g/kg, ml/l, buc); altfel rămân separate | ✅ | Testat |
| Adăugare rapidă („2 kg cartofi, lapte, 6 ouă”), prin Milo (add_to_shopping) și din Inbox | ✅ | Voce: dictare din tastatură |
| Shopping mode: bife mari, progres, grupare pe raioane, ascunde bifate | ✅ | |
| Preț estimat, total estimat vs bugetul Alimente; preț real din bon | ✅ | |
| Bifarea nu e cheltuială; necumpăratele rămân pentru data viitoare; refolosirea listelor | ✅ | |
| Bon: fotografie → AI propune magazin, dată, total, produse → potrivire cu lista → confirmare | ✅ | ~1–2 cenți/bon; fără AI sau la eșec → introducere manuală |
| O singură tranzacție reală; bonul dublat e blocat (aceeași imagine sau magazin+dată+total) | ✅ | Legătura bon–tranzacție–listă păstrată |
| Lista accesibilă din Today | ✅ | Rând discret, doar când ai ceva de cumpărat |
| Actualizarea inventarului din bon | ⏳ | Cu My kitchen (partea 3), dacă activezi inventarul |
### Partea 3 — My kitchen
| Cerință | Status | Note |
|---|---|---|
| My kitchen.: mesaj Milo din date, cost estimat, zile planificate, timp mediu; mesele de azi; meniu săptămânal vertical | ✅ | Micul dejun nu e impus (mesele se aleg în Profil) |
| Profil alimentar: persoane, mese, excluderi, preferințe, alergii (sensibile, declarate), buget, magazine, timp, aparate, resturi, varietate | ✅ | |
| Cookbook: listă compactă pe categorii (Traditional, Italian, Fresh Salads, Oven & Gratin, Bowls), căutare, filtre discrete (categorie, proteină, timp, favorite), inimă, ultima dată gătită | ✅ | Fără poze mari; poza apare doar dacă o adaugi |
| Detaliu: porții ajustabile cu unități coerente, ingrediente cu stoc, pași, durate, cost estimat, notițe, rating | ✅ | Testat |
| Import din link (date structurate schema.org); fără ingrediente → păstrează linkul și cere completare, nu inventează | ✅ | Instagram/TikTok: doar linkul |
| Flux „Vineri vreau lasagna”: meniu → lipsurile în Shopping fără dubluri → timp de gătit în Planner → stoc scăzut doar la „Am gătit” | ✅ | Testat cap-coadă |
| Costul estimat nu devine cheltuială | ✅ | Cheltuiala vine din bon |
| Inventar opțional: din cumpărăturile confirmate, scade la gătit, neconfirmat marcat, editare manuală | ✅ | |
| Milo: get_kitchen, plan_meal (cu confirmare), create_recipe (cu confirmare); respectă alergiile și excluderile | ✅ | „Propune-mi un meniu” din My kitchen |
| Substituții editabile | 🟡 | Prin editarea rețetei sau a produsului din listă |
| Nutriție orientativă | ✅ | Doar dacă rețeta o are; nu e numărător de calorii |
| Import rețete JSON (fișier, text lipit, „Rețetele Ora (27)” inclus în aplicație), fără dubluri la reimport | ✅ | Testat cu Ora_retete.json |
| Detaliu: categorie, proteină, timp total, „din cămară”, păstrare și siguranță (pliate), favorit, „Am gătit-o azi” | ✅ | |
| Meniu: cina implicit 4 porții, devine automat prânzul de a doua zi (dacă e liber); înlocuiește / mută / porții / gătit / scoate se propagă la pereche | ✅ | Testat; se oprește din Profil |
| Lista din meniu: însumează, sare peste cămară și prânzurile-pereche, pe raioane, „am acasă”, se actualizează când schimbi meniul, bifat/manual rămâne | ✅ | Testat |
| Shopping: „Copiază lista” | ✅ | Clipboard sau Share |
| „Ce gătim?”: 3 idei din bibliotecă — evită ce ai gătit recent, alternează stil/proteină/cartofi-orez-paste, 20–45 min, ce ai în casă, favorite; „Alte idei” nu repetă | ✅ | Testat; nimic nu se planifică singur |
| Share Sheet (Instagram etc.) | ⛔ | Necesită aplicația nativă (etapa 6); acum: lipești linkul |

## Etapa 5 — Personal wellbeing ✅
### Partea 1 — My cycle
| Cerință | Status | Note |
|---|---|---|
| Înregistrare început/sfârșit, editare, ștergere; check-in zilnic (simptome, intensitate, notițe) | ✅ | |
| Statistici pe mediană; predicție ca interval, cu încredere; faza de azi | ✅ | Testat; fără date suficiente o spune explicit |
| Fereastră fertilă opțională (oprită implicit) | ✅ | Doar orientativă, nu contracepție |
| Confidențialitate: Milo doar cu permisiune separată, excluse din căutare/Insights; jurnalul spune „Înregistrare privată” | ✅ | |
| Export raport (markdown) pentru medic; ștergere completă, inclusiv valorile din istoricul acțiunilor | ✅ | Testat |
| Memento-uri discrete | ✅ | Text neutru în notificare |
| Blocare separată (PIN/Face ID) și criptare E2E | ⏳ | Decizie: fără, deocamdată |

### Partea 2 — My insights
| Cerință | Status | Note |
|---|---|---|
| Filtru săptămână / lună / an, navigare între perioade, comparație cu perioada anterioară | ✅ | |
| 4 indicatori: sarcini finalizate, timp planificat, consecvență obiceiuri, economisit | ✅ | Timpul = reuniunea intervalelor |
| Reflecția lui Milo (Haiku), doar la cerere; nu se regenerează pentru aceleași cifre | ✅ | Arată când datele s-au schimbat |
| Where my time goes (donut pe categorii) | ✅ | |
| Planificat vs. efectiv: doar durate măsurate; sfat de ajustare doar după ≥3 măsurători | ✅ | Testat |
| Amânări (fără eticheta „procrastinare”), restanțe și timp de recuperat | ✅ | |
| Obiceiuri (consecvența exclude zilele neînregistrate), bani, obiective și proiecte, echilibru, bucătărie | ✅ | |
| Fără statistici fictive; ciclul nu apare | ✅ | Testat |

### Partea 3 — Rapoarte
| Cerință | Status | Note |
|---|---|---|
| Weekly Reset: duminică 19:00, bilanț + săptămâna care vine (termene, plăți, timp liber) + trierea Inbox-ului | ✅ | Notificarea deschide raportul |
| Monthly Reset: pe 1, 09:00, despre luna trecută | ✅ | |
| Quarterly Review: pe 1 al trimestrului, combinat cu Monthly într-o singură notificare | ✅ | Testat |
| Povestea lui Milo pe baza secțiunilor calculate, la cerere | ✅ | |
| Comutatoare pentru Monthly și Quarterly în Notificări | ✅ | |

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
slogan · disponibilitatea numelui · formulele scorurilor și predicțiilor · găzduirea web (Vercel sau Cloudflare Pages).

## Skin Ritual (modul nou, cerut după etapa 5) ✅
| Cerință | Status | Note |
|---|---|---|
| Ecran propriu „Skin Ritual. — Your daily moment of care.”, în My Life și card compact pe Today | ✅ | Accent lavender, aceleași fonturi și componente |
| Calendar luni–duminică, navigare între săptămâni, istoric, ziua curentă evidențiată, indicator discret (dimineață/seară) | ✅ | |
| Morning / Evening cu pași în ordine: număr, produs, categorie, foto, cantitate, instrucțiuni, bifă, omis, opțional | ✅ | Bare de progres separate; opționalele nu blochează finalizarea |
| My Products: 17 produse preîncărcate, fișă editabilă (foto proprie, active, PAO, status, observații), refolosită în toate rutinele | ✅ | Ștergere blocată cât timp e în program |
| Programul săptămânal preîncărcat exact; editabil integral | ✅ | Versiuni cu „valabil de la” → istoricul nu se schimbă (testat) |
| Exfolierea de duminică doar manuală; lunea de după, retinolul → hidratare | ✅ | Testat |
| Reguli: siguranță vs. preferințe (retinoizi doar seara, nu doi retinoizi, toner exfoliant fără retinoid/azelaic, seri iritante consecutive, SPF ultimul, sarcină, Medicube seara, Deep Vita C joi, Ceramide crema principală) | ✅ | Testat |
| Skin Diary: foto, 6 indicatori 1–5, observații, comparare foto, evoluție pe săptămâni/luni | ✅ | Privat: nu ajunge la Milo/căutare/Insights; intră doar în backup-ul tău |
| Progres: % rutine, dimineți/seri, frecvența activelor, evoluția pielii, calendar lunar | ✅ | Fără penalizări; zilele dinaintea modulului nu contează |
| Personalizare: adaugă/elimină, drag & drop, înlocuiește, copiază zi, doar o dată, șablon, rutine salvate, Recovery Mode | ✅ | |
| Notificări opționale dimineața/seara | ✅ | Doar dacă rutina nu e deja bifată |
| Evening Review: doar un rând discret | ✅ | |
| Dark mode | ⏳ | Aplicația nu are încă temă întunecată; modulul folosește doar culorile din temă, deci o va prelua |

## Reading Room (modul nou) ✅
| Cerință | Status | Note |
|---|---|---|
| „Reading Room. — Not just what I read, but what stays with me.”; Reading · Library · Thoughts · Journey | ✅ | Fără coperți sau imagini; serif pentru titluri, linii fine, bare subțiri |
| Reading: rezumatul anului, Currently reading (mai multe cărți), Log progress, Save a thought, Up next, A thought to keep | ✅ | |
| Sesiuni: pagina atinsă sau pagini citite, timp opțional, dată; corectare și ștergere cu recalculare | ✅ | Testat |
| Library: 8 categorii (Favorites și To buy = marcaje), căutare, filtre, sortare, gen, colecții | ✅ | Doar titlul e obligatoriu |
| Pagina cărții: detalii, progres, sesiuni, idei, rating, impresie; editare/status/ștergere | ✅ | Ștergerea păstrează ideile |
| Thoughts: 4 tipuri + favorite, carte opțională (autor preluat), pagină, etichete, căutare, filtre, Rediscover | ✅ | |
| Ideas into action: activitate sau obicei, doar la alegere | ✅ | |
| Journey: lună/an/tot, statistici, grafice discrete, Reading Calendar cu detaliile zilei, istoric sesiuni | ✅ | Paginile din sesiuni; cărțile terminate fără sesiuni se socotesc la data finalizării (fără zile sau timp inventat) |
| A year of reading: obiectiv cărți/pagini, cărți planificate, inel subțire, rămase, media lunară, depășire, arhivă pe ani | ✅ | Cartea intră în anul în care a fost terminată (testat) |
| A year between pages: retrospectivă pe an, carte favorită aleasă manual | ✅ | |
| Today (carte + Log), Evening Review (notă facultativă, fără dublare), obicei legat, memento opțional | ✅ | Memento-ul nu apare în zilele în care ai citit |
| Căutare globală: cărți și însemnări | ✅ | |

## Wellness (modul nou) ✅
| Cerință | Status | Note |
|---|---|---|
| O singură secțiune „Wellness. — Feel good, at your own pace.” cu segmented control Movement / Daily Dose | ✅ | Fără pagină intermediară; Skin Ritual și Reading Room neatinse |
| Movement: calendar săptămânal (planificat / făcut / azi / odihnă), Today's Movement + Start workout, mesaj fără antrenament, Weekly Goal, 3 accesări | ✅ | |
| My Routines: denumire, tip, durată, exerciții (serii, repetări, greutate, pauză, observații), reordonare, duplicare, arhivare | ✅ | Fără rutine predefinite |
| Training Plan: rutină pe zi, săptămânal; mutare/omitere doar pentru o dată; apare în planner doar dacă aleg | ✅ | Activități reale în planner cu cheie unică → fără duplicate (testat) |
| Active Workout: valori precompletate din ultima sesiune, ajustare rapidă, bife pe serii, odihnă automată opțională, serie în plus, omite/înlocuiește/reordonează/adaugă, pauză/reluare, salvare automată | ✅ | Rezistă la reîncărcare (testat) |
| Finish workout salvează sesiunea fără a modifica rutina; rezumat cu durată, exerciții, serii, recorduri, observație opțională | ✅ | „You showed up for yourself today.” |
| Log activity în câteva secunde (8 tipuri, dată, durată opțională) | ✅ | |
| Workout History: calendar, istoric, număr pe săptămâni/luni, evoluția fiecărui exercițiu, recorduri, durate | ✅ | Graficele doar aici |
| Daily Dose: data, calendar (sage / bej / gri / neutru), progres, grupat Morning/Midday/Evening/Before bed, bifă dintr-o atingere | ✅ | „Your daily ritual is complete.” |
| Manage supplements: doză + unitate, momente și ore (mai multe pe zi), frecvență, zile, instrucțiuni, motiv, început/final cură, notificări, stoc | ✅ | Pauză, reluare, arhivare fără pierderea istoricului |
| Smart Inventory: scădere o singură dată, revenire la anulare, Restock, zile rămase, alertă discretă | ✅ | Testat |
| Notificări grupate pe oră, oprite după confirmare; „Remind me later”; memento antrenament | ✅ | Pe iPhone, notificările web nu au butoane: atingerea deschide grupul cu „Mark all as taken”. Pe Android/desktop apar butoanele |
| Milo: rezumat Movement + Daily Dose în briefing și Evening Review; antrenament ratat → propunere, fără mutare automată; fără recomandări de doze | ✅ | |
| Today: un singur indicator compact Wellness (Movement / Daily Dose) | ✅ | Ascuns când nu e nimic programat |
| Import JSON în Library (fișier sau text lipit): status → Finished / Currently reading / Want to read, date, pagini, progres, ISBN, rating cu jumătăți de stea; fără duplicate (titlu+autor fără diacritice sau ISBN) | ✅ | Testat cu fișierul real: 21 terminate + 1 în lectură |

## Wellness · plan din consult (decembrie 2026) ✅

| Cerință | Status | Note |
|---|---|---|
| Wellness: Today (Today's Essentials) · Treatment · Movement; Hydration, Sleep în sheet-uri; Health Journey și My Progress pe pagini proprii | ✅ | Fără secțiune nouă în meniu |
| Tratamente pe perioade: fier o zi da/o zi nu de la data începerii (peste luni/ani/DST), D3+K2 zilnic, etapa D3 2000 UI cu confirmarea produsului | ✅ | Testat; dozele omise nu se reprogramează |
| Statusuri Upcoming/Taken/Missed/Rest day/Completed; progres, administrări făcute/rămase, ultima doză estimată, calendar lunar per tratament | ✅ | Zilele de pauză nu intră în consecvență |
| Mutarea începutului păstrează durata și mută etapa următoare | ✅ | Testat |
| Stoc: introdus manual, scade la bifare, revine la anulare, „+ cutie nouă”, alertă la ~7 zile | ✅ | Notificare „Your supplements are running low.” la 7 și 3 zile |
| Notificări proprii: 13:00 vitamina D, 16:00 fier doar în zilele lui | ✅ | Web push iOS: fără butoane de acțiune |
| Celelalte suplimente rămân în Bibliotecă, nu în program | ✅ | Ales la configurare |
| Hidratare: 8 pahare × 250 ml, umplere la atingere, anulare, cantitate liberă, obiectiv progresiv 1000→2000, medii, max. 2 notificări | ✅ | |
| Mișcare: 30 min/zi ușor-mediu + 120 min/săpt. mediu-intens fără dublare; plan decembrie (plimbări 18:15) și din ianuarie (sală L/Mi/V) | ✅ | Testat |
| Somn în Evening Review (o atingere), medii, evoluție, notificare opțională pentru rutina de seară | ✅ | |
| Weekly check-in duminică seara (9 indicatori, 1–5, observații) | ✅ | Fără interpretări medicale |
| Health Journey: checklist, programări (dată, oră, locație, medic, notițe), memento-uri, atașamente (max. 4 MB), calendar cu date orientative recalculate | ✅ | Nu se trimit lui Milo |
| Planner: suplimente, mișcare, consultații, Evening Review în timeline; bifări în ambele sensuri, fără dubluri | ✅ | Testat |
| Home: Today's wellness compact + „+250 ml” | ✅ | |
| Kitchen: etichete din ingrediente (High protein, Healthy fats, Iron, Fiber, Quick breakfast, Meal prep, Balanced, Office lunch), soia și alimentele evitate semnalate și excluse din „Ce gătim?”, grăsimi sănătoase la prânz | ✅ | Testat |
| Avertisment discret cafea/lactate/ceai/magneziu la < 2 ore de fier | ✅ | Doar avertisment |
| Habit Tracker legat de Wellness | ⏳ | Obiceiurile rămân separate (fără dubluri) |

## Milo 2.0 · Etapa 1: Intelligence & Personality ✅

| Cerință | Status | Note |
|---|---|---|
| Router local (fără AI): Haiku 5.5 pentru conversații și cereri simple, Sonnet 5.5 pentru planificare/reorganizare/analiză/mai multe module | ✅ | `claude-haiku-5-5`, `claude-sonnet-5-5` verificate în documentație; prețuri 0,10/0,50 și 2/10 USD per milion |
| Escaladare Haiku → Sonnet (instrumentul `ask_senior`), o dată pe mesaj | ✅ | Testat |
| Instrumente pe cerere (8–17 din 37), context dinamic (azi / azi+mâine / 7 zile), rânduri de modul doar când contează | ✅ | Testat |
| Cache: persona + instrumente, context stabil, ultimul mesaj; ora exactă separat | ✅ | Testat pe proxy |
| Pași limitați: 4 (Haiku) / 6 (Sonnet); efort „low” la conversații | ✅ | |
| Continuări scurte („da”, „mută-le pe mâine”) păstrează ruta conversației | ✅ | Testat |
| Personalitate nouă „Organized mind. Warm heart. A little sarcasm.” + reguli de comunicare + filozofia de planificare | ✅ | Calitatea reală se verifică în conversație |
| Orice modificare = propunere; previzualizare pe copie, confirmarea aplică exact ce s-a văzut; o singură atingere pentru mai multe modificări; anulare | ✅ | Testat |
| Proxy: modele, efort, instrumente și mesaje validate pe server; limită de rată și blocare la cod greșit (în memoria instanței) | ✅ | Limită persistentă: etapa „Buget pe server” |
| Memoria: selecție pregătită pentru 2.0 (toată până la 20 de elemente), câmp `section` opțional, fără migrare | ✅ | Memoria existentă neatinsă |
| Consum real pe răspuns (model, tokeni, cache, cost) în ecranul Milo › detalii | ✅ | Comparația reală după folosire |

## Movement (secțiune proprie, separată de Wellness) ✅

| Cerință | Status | Note |
|---|---|---|
| Today · Plan · Challenges · Progress; Wellness păstrează suplimente, hidratare, somn, recuperare | ✅ | Linkurile și notificările vechi duc în Movement |
| Istoricul vechi rămâne în aceeași colecție (`workouts`), fără rescriere | ✅ | Testat în browser: date create cu versiunea veche, deschise cu cea nouă |
| 30 de exerciții (18 + extensia 01) cu ilustrațiile furnizate, decupate fără pierderi; ghid, reglaje pe aparat și sală, Gym Confidence | ✅ | Fallback discret dacă lipsește o imagine |
| Import program/bibliotecă cu previzualizare; activare doar la data confirmată; 36 + 12 sesiuni; reimport fără dubluri; export | ✅ | Schema: `docs/movement-schema.md` |
| Agenda: o activitate cu id stabil pe sesiune, sincronizare în ambele sensuri | ✅ | Testat |
| Workout Mode cu salvare la fiecare atingere, reluare, sesiuni parțiale | ✅ | |
| Greutatea propusă doar pentru același exercițiu + locație + aparat | ✅ | |
| Provocări calculate din activități unice; pauză, zile libere, fără penalizare | ✅ | |
| Fotografii și măsurători | ✅ | Doar pe telefon; nu intră în backup și nu ajung la Milo |
| Dark mode | – | Aplicația are doar temă luminoasă |

## My Life · reorganizare (etapa 1) ✅

| Cerință | Status | Note |
|---|---|---|
| Trei grupe în ordine fixă; Finance, Inbox și Goals scoase din meniu și din căutare | ✅ | `LIFE_MENU` în `src/domain/modules.ts`; datele, ecranele și legăturile lor rămân |
| Spațiere mai compactă, rezumate dinamice și bară de jos păstrate | ✅ | |

## Projects: reconstruire (ianuarie 2027)

| Cerință | Stare | Note |
|---|---|---|
| Next actions, Active, Paused (restrâns), Completed & archived | ✅ | |
| Creare cu nume, termen, descriere | ✅ | doar numele e obligatoriu |
| O singură pagină: antet, Next step, Tasks, grupuri, Notes & Links, Budget | ✅ | fără taburi |
| Progres = sarcini finalizate ÷ total | ✅ | înlocuiește ponderile și efortul de mai sus; subtaskurile și evenimentele nu se numără |
| Etapele vechi → grupuri de sarcini | ✅ | aceeași colecție `milestones`, aceleași id-uri; `weight`, `dueDate`, `dependsOn` rămân în date |
| Aceeași sarcină în proiect, Today și Planner | ✅ | o sarcină nedatată se editează în proiect, ca foaia din Today să n-o programeze singură |
| Pauză fără restanțe, notificări și recomandări | ✅ | `quietProjectIds`; și pentru proiectele încheiate |
| Buget opțional cu plăți pe cheltuială | ✅ | independent de Finance; înregistrările vechi se citesc prin `expenseView` |
| Import/export JSON | ✅ | `docs/project-schema.md` |
| Goals scos din interfața proiectului | ✅ | `goalLinks` păstrate |

## Today: Daily rituals (ianuarie 2027)

| Cerință | Stare | Note |
|---|---|---|
| Scoase: Priorități / Planificat / Timp liber, Today’s wellness, rândul de obiceiuri | ✅ | timpul liber rămâne în briefingul Milo; somnul în Evening Review și Wellness |
| Daily rituals.: Hydration, Supplements, Reading, Skin ritual, Walk, obiceiurile active de azi | ✅ | `src/domain/dailyRituals.ts` citește din secțiuni; nu există tracker separat |
| Ascundere și reordonare | ✅ | `profile.todayRituals`; la Reading, `readingSettings.showOnToday` |
| Obiceiuri care înseamnă același lucru cu un ritual | ✅ | un singur cerc; `habit.linkedTo` (`none` = separat), ținute la zi de `syncRitualHabits` |
| Obiectiv zilnic de lectură | ✅ | ținta obiceiului legat sau `readingSettings.dailyGoal`; fără obiectiv, orice lectură completează cercul |
| Today’s movement: planificat, în desfășurare, finalizat, Rest day. | ✅ | `movementCard` |

## Skin Ritual: redesign estetic (ianuarie 2027)

| Cerință | Stare | Note |
|---|---|---|
| Taburi Today, My Shelf, Routine, Progress | ✅ | linkurile vechi (`tab=products`, `tab=schedule`) merg în continuare |
| Skin Diary scos din interfață | ✅ | colecția `skinDiary` rămâne salvată |
| 21 de ilustrații, asociate după brand și nume | ✅ | `assets/skin`, `src/domain/skinArt.ts`; produsele nu se modifică, statusurile din manifest nu se folosesc |
| Imagine proprie sau altă ilustrație pentru orice produs | ✅ | `photo` are prioritate, apoi `illustration`; PNG-urile transparente rămân transparente |
| Accentul zilelor în Routine | ✅ | `routineTone`, din produsele serii; doar vizual |
| Progress: calendar, progres lunar, Morning, Evening | ✅ | statisticile pe ingrediente și din jurnal nu se mai afișează |
| Sincronizare cu Daily rituals | ✅ | aceleași bife (`skinDayLogs`) |

## Cookbook: ilustrații pentru rețete

- Ilustrația apare doar în pagina rețetei, după titlu și favorit, direct pe fundal (fără ramă, card, umbră). Lista rămâne fără imagini. Fără ilustrație nu se rezervă spațiu.
- Ordinea: imaginea proprie (`imageUri`) → ilustrația aleasă manual (`illustration`) → ID-ul original → titlul exact, doar în aceeași categorie și doar dacă potrivirea e unică. Se află la afișare; rețetele nu se modifică și nu se reimportă.
- `illustration`: absent = automat, `null` = fără ilustrație, altfel cheia din colecție. Se schimbă din „Editează” → „Imagine”.
- Colecție nouă: PNG-urile și `manifest.json` în `assets/cookbook/<colecție>/`, apoi `python3 scripts/cookbook_art.py`.
- Colecții: Breakfast 33, Traditional 41, Italian 21, restul 45 (Bowls & Salads, Modern & Oven, Snacks; potrivire după titlu în orice categorie) = 140. `sourceIds` din manifest = ID-uri vechi ale aceleiași rețete („Ardei umpluți cu carne și orez”, „Broccoli gratinat cu pui și brânză”); dacă există ambele rețete, ilustrația nu se pune automat.

## Reading Room: Little Literary Journal (ianuarie 2027)

- Doar aspect: nicio colecție și niciun câmp nou. Cotoarele și cartea cu semn sunt SVG-uri din `src/ui/readingArt.tsx`; culoarea, modelul și înălțimea vin din ID-ul cărții, grosimea din pagini (`src/domain/readingShelf.ts`).
- Raftul arată cărțile terminate în perioada aleasă; anul obiectivului și „A year of reading” urmează perioada din Journey.
- `avgPagesPerDay` = paginile din sesiuni / zilele distincte cu sesiuni, altfel „—”. Totalul „Pagini citite” include și cărțile terminate fără sesiuni, o singură dată.
- „Cartea favorită” cere marcajul Favorită sau un rating; pe an are prioritate cartea aleasă în retrospectivă.
- „A thought to keep” alege dintre citate; fără citate, dintre celelalte însemnări.

## My Habits: ilustrații (ianuarie 2027)

- Registru: `assets/habits/manifest.json`, fișiere în `assets/habits/illustrations`. Ilustrație nouă = PNG + o intrare în manifest, fără alt cod.
- `Habit.illustration`: cheie aleasă, `null` = iconița clasică, absent = obicei neconfigurat (primește implicit ilustrația doar la cele cinci nume exacte). Se reține la redenumire.
- Etichetele și aliasurile servesc doar căutării din selector. Nu se creează obiceiuri și nu se schimbă istoricul, obiectivele sau frecvențele.
- Today rămâne cu iconițele lui: bulina de acolo e prea mică pentru ilustrații.

## Wellness: ilustrații și carafa de apă (ianuarie 2027)

- Registru: `assets/wellness/manifest.json`. Produs nou = PNG + o intrare în `supplements` cu numele exact; fără asociere sau fără fișier apare iconița generică.
- Carafa (`src/ui/wellnessArt.tsx`) arată `total / obiectiv` limitat la 0–1, din `hydrationLogs`, sursa unică pentru Wellness, Today și My Habits. Cifra rămâne cea reală și peste obiectiv. Tranziție de 420 ms, oprită la prefers-reduced-motion.
- „+250 ml” folosește mărimea paharului din setări; corecția e „Altă cantitate” → „Anulează ultima”.
- Movement și Sleep & Recovery refolosesc ilustrațiile `walking` și `sleep` din My Habits.
- În Treatment ilustrația stă pe rândul cu progres; în lista zilei apare doar la suplimentele fără tratament.

## My Cycle: rafinare vizuală (ianuarie 2027)

- Doar prezentare (`src/domain/cycleView.ts`); datele, `cycle.ts` (estimarea), exportul, notificările și setările rămân neschimbate.
- Calendar: plin = înregistrat, contur punctat = intervalul în care ar putea începe următoarea (`earliest`–`latest`), contur închis = azi, contur roz subțire = zile presupuse când sfârșitul nu e notat.
- Istoric: bară doar la ciclurile finalizate care intră și în calcule; ciclul curent e separat, fără bară.
- Simptome: proporțiile și energia medie apar de la 5 zile cu check-in; sub acest prag se arată doar ce s-a notat.

## No sugar și istoricul hidratării (ianuarie 2027)

- „No sugar” trece o singură dată din `quit` în `check` (`migrateNoSugar`, la pornire): zilele confirmate rămân realizate, alunecările rămân nerealizate, zilele fără înregistrare rămân neatinse. `uncheckedFrom` = de când o zi încheiată fără bifă e nerealizată. Tipul „Renunțare” există în continuare pentru alte obiceiuri.
- Apa: `hydrationLogs` e singura sursă. `editWater` și `deleteWater` lucrează pe o înregistrare și actualizează obiceiul în aceeași salvare; operațiile rulează pe rând, cantitatea e 1–3000 ml, iar totalul nu coboară sub 0.
- După o înregistrare apare 6 secunde mesajul cu „Anulează”. Aceeași cantitate atinsă de două ori în sub 500 ms se notează o singură dată.
- Istoricul zilei se deschide din „Istoric ›” (Wellness și fereastra din Today) sau atingând o zi din graficul Hydration.

## Today și Smart Schedule (ianuarie 2027)

- **Tipul zilei** (`src/domain/dayType.ts`) e sursa unică pentru Today, Planner, recurențe, notificări și Milo: alegerea manuală (`dayOverrides`: concediu, zi liberă, lucrez) → sărbătoare legală → weekend / programul obișnuit de lucru.
- **Sărbătorile legale** stau în `src/data/holidays-ro.json` (Codul muncii, art. 139; `verifiedOn` = ultima verificare). O lege nouă = un rând nou, cu `from` / `until`. Paștele ortodox și Rusaliile se calculează.
- **Recurențe**: `daytype` (zile lucrătoare / weekend / zile libere). Seriile luni–vineri existente devin „zile lucrătoare” de la data migrării; `past` păstrează regula veche pentru zilele trecute. Rutinele nu sunt atinse. Activitățile reale și cele individuale nu dispar niciodată din cauza tipului zilei.
- **Editare / ștergere**: doar aceasta, de acum înainte (seria se împarte în două), toată seria.
- **Timeline**: înălțime vizuală minimă pentru activitățile scurte (durata rămâne reală); simultan nu înseamnă conflict, decât dacă utilizatoarea îl păstrează ca atare. Culorile pastel și ora curentă discretă sunt doar pe Today.
- **Milo** vede tipul zilei și programul de lucru; orice activitate nouă rămâne o propunere de confirmat.

## Insights: Weekly / Monthly / Yearly (ianuarie 2027)

- Calculele: `src/domain/insightsStory.ts` (fapte pe zile → totaluri, comparații, momente, capitole). Ecranul: `src/app/(tabs)/insights.tsx`, piesele în `src/ui/insightsStory.tsx`, ilustrațiile SVG în `src/ui/seasonArt.tsx`.
- **Timp înregistrat** = cronometru, durate confirmate, antrenamente, sesiuni de lectură. Un antrenament legat de o sarcină se numără o dată; durata estimată la bifarea din Planner nu e timp înregistrat. **Din program** = activitățile finalizate și evenimentele trecute, după durata din calendar; afișat mereu separat. Timpul suprapus se împarte egal între categorii.
- **Consecvența** ține de frecvență: zile reușite ÷ zile programate cu rezultat cunoscut; la „de N ori pe săptămână” se judecă săptămânile încheiate (săptămâna ține de luna în care se termină).
- **Comparații**: o perioadă în curs se compară cu la fel de multe zile din cea dinainte; sub 3 zile cu activitate nu se compară nimic.
- **Momente**: obiective, etape, proiecte, economii, cărți, recorduri (doar față de un rezultat anterior), serii de minimum 7 zile. Data încheierii unui obiectiv sau proiect vine din jurnalul de acțiuni; dacă lipsește, din ultima modificare.
- **Milo** scrie doar la cerere; textul se salvează și nu se plătește din nou la deschidere. Rezumatul trimis respectă permisiunile pe module și nu conține bani sau ciclu.
- Secțiunile vechi (planificat vs. efectiv, amânări, bani, obiective, bucătărie, rapoarte) sunt în „Detalii și rapoarte”.

## Movement flexibil (ianuarie 2027)

Planul se adaptează vieții, nu invers. Patru lucruri stau separat: șabloanele (`routines`), sesiunile planificate (`plannedSessions`), sesiunile făcute (`workouts`, cu instantaneul lor) și biblioteca (`exercises`). Modificarea unui șablon sau a planului nu atinge niciodată ce s-a făcut.

- **Înainte de start** seriile, greutățile și omisiunile se scriu în planul zilei (`setPlan`, `skip`); cronometrul pornește la „Start Workout” sau la prima serie bifată. Schimbările de structură întreabă „Doar azi” sau „Și în viitoarele, de același tip” (`useStructure`).
- **Mutare**: orice dată, păstrare alături, schimb de zile sau mutarea programului întreg, mereu la alegere. Evenimentul din Planner urmează sesiunea. `originalDate` ține data inițială; „Restaurează programul” readuce sesiunile neîncepute, fără istoric.
- **Rezumatul** (`/movement/session/[id]`) e aceeași înregistrare ca în Progress; corectura sau ștergerea recalculează totul.
- **Minute** (`movementMinutes.ts`): timpul suprapus al unei activități cu altă înregistrare se numără o dată. **Calorii**: valoarea introdusă are prioritate; altfel MET − 1 (2024 Adult Compendium) × kg × ore, afișat cu „≈”; fără greutate nu se estimează. `external` e pregătit pentru Apple Health, neimplementat.
- **Provocări**: progresul se calculează din activități la fiecare afișare, nu se salvează. Cerculețele = pașii țintei; calendarul perioadei e separat.
- **Evoluția** compară doar același exercițiu, pe același aparat, cu aceeași citire a greutății. Nu recomandă greutăți și nu interpretează o scădere.
- Mesajele sunt toast-uri cu „Anulează” (`useAct`).

## My Workouts: biblioteca de antrenamente (ianuarie 2027)

- Datele: `src/data/movement/workouts-16.json` și `exercises-expansion-02.json` (17 exerciții; `loadMode` și `perSide` potrivite cu tipurile din aplicație). Logica: `src/domain/workoutLibrary.ts`. Ilustrațiile din arhivă au fost decupate (fundal transparent, WebP), desenul e neschimbat.
- **Pachetul se pune o singură dată** (`movementSettings.packs`), doar adăugare după id (`ora-…`). Un antrenament șters nu revine singur; există „Readu…” în josul paginii.
- **Șablon ≠ sesiune**: la Start și la Programează se copiază exercițiile, tipul și intensitatea. Editarea sau ștergerea șablonului nu atinge calendarul sau istoricul.
- **Pentru început**: `beginner` pornește cu 2 serii la forță; seriile din șablon, cardio și mobilitatea rămân.
- **Import JSON** (`kind: ora.movement.workout-library`), cu previzualizare: antrenamentele greșite sau cu exerciții lipsă sunt raportate și sărite. Cele existente nu se suprascriu.
- Side Plank, Heel Taps, Bicycle Crunch și Elliptical au în pachet o singură poziție desenată; ghidul spune asta.
