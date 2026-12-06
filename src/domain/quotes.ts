/**
 * Gândul zilei — un citat scurt, cald, diferit în fiecare zi.
 * Ordinea e amestecată determinist pe an, așa că nu se repetă până nu trec toate.
 */
import type { LocalDate } from './types';

export const QUOTES: string[] = [
  'Nu trebuie să faci totul azi. Doar următorul pas, făcut cu blândețe.',
  'Ziua de azi nu-ți cere perfecțiune, doar prezență.',
  'Pașii mici, făcuți des, ajung mai departe decât saltul care nu mai vine.',
  'Ai voie să te odihnești fără să-ți câștigi odihna.',
  'Fă loc azi pentru un lucru care te bucură doar pe tine.',
  'Ce plantezi azi în liniște, înflorește mâine fără zgomot.',
  'Ești mai departe decât erai acum un an. Uită-te înapoi din când în când.',
  'Un plan bun lasă loc și pentru o cafea băută pe îndelete.',
  'Nu te grăbi să ajungi. Bucură-te puțin și de drum.',
  'Tot ce contează azi încape într-o listă scurtă.',
  'Curajul nu face zgomot. Uneori e doar „încerc din nou mâine”.',
  'O zi obișnuită e făcută din mici lucruri frumoase. Caută-le.',
  'Fii pentru tine prietena pe care o ești pentru alții.',
  'Progresul lent tot progres se numește.',
  'Respiră. Ai mai trecut prin zile pline și ai ieșit bine din ele.',
  'Începe cu ce e ușor. Elanul vine pe drum.',
  'Disciplina e un fel de grijă față de cine vei fi mâine.',
  'Nu tot ce e important e și urgent. Alege cu blândețe.',
  'Azi e o pagină nouă. Scrie pe ea ceva ce-ți place.',
  'Ce faci în fiecare zi contează mai mult decât ce faci din când în când.',
  'Lumina bună vine și după zilele cenușii.',
  'Spune „nu” unui lucru mărunt, ca să poți spune „da” unuia care contează.',
  'Ai voie să fii mândră de lucrurile mici.',
  'Liniștea e și ea o formă de productivitate.',
  'Grija pentru tine nu e un premiu, e temelia.',
  'Un singur lucru bine făcut poate schimba toată ziua.',
  'Visurile mari se construiesc din dimineți obișnuite.',
  'Nu compara capitolul tău de mijloc cu finalul altcuiva.',
  'Când nu știi de unde să începi, începe cu o cană de ceai și o listă.',
  'Zâmbește-ți în oglindă. E un început bun pentru orice zi.',
  'Ritmul tău e ritmul potrivit.',
  'Ce azi pare greu, mâine o să-ți pară firesc.',
  'Ordinea din jur aduce liniște înăuntru.',
  'Fă azi un lucru pe care eu-ul tău de mâine o să ți-l mulțumească.',
  'Nu e nevoie să vezi toată scara. Urcă doar treapta de azi.',
  'Bucuria se ascunde în detalii: o carte, o plimbare, un mesaj drag.',
  'Tu decizi cât de mult loc le faci grijilor azi.',
  'Încrederea crește din promisiunile mici pe care ți le ții.',
  'Fiecare zi e o nouă șansă de a fi blândă cu tine.',
  'Mergi mai încet dacă trebuie, dar mergi.',
  'Frumosul nu trebuie căutat departe. Uneori e chiar la fereastră.',
  'Când e prea mult, alege trei lucruri. Restul poate aștepta.',
  'E în regulă să schimbi planul. Important e să nu renunți la tine.',
  'Energia ta e prețioasă. Pune-o acolo unde contează.',
  'Azi poate fi ziua în care începi ceva frumos.',
  'Un „bine” spus din inimă valorează mai mult decât un „perfect” forțat.',
  'Și cele mai lungi drumuri se fac pas cu pas.',
  'Recunoștința face din ce ai deja destul.',
  'Lasă ziua de ieri acolo unde e. Azi ai mâinile libere.',
  'Ai tot ce-ți trebuie ca să faci următorul pas.',
  'Grădina nu înflorește într-o zi, dar înflorește.',
  'Nu ești în urmă. Ești exact unde ai ajuns, și de aici se merge mai departe.',
  'Fă-ți timp pentru oamenii care te fac să râzi.',
  'Mici obiceiuri, mari schimbări.',
  'Odihna nu e timp pierdut, e timp în care te aduni.',
  'Ziua ta merită un început liniștit.',
  'Ce știi azi e suficient ca să începi.',
  'Ascultă-te. Corpul și mintea îți spun des ce le trebuie.',
  'Să termini e frumos. Să începi e curajos.',
  'Fiecare „azi” bine trăit face un „mâine” mai ușor.',
  'Poți fi în continuă schimbare și minunată în același timp.',
  'Ai grijă de lucrurile mici și cele mari se așază singure.',
  'Ce faci cu drag se vede.',
  'Răbdarea nu înseamnă să aștepți, ci să continui liniștită.',
  'Gândește-te la un lucru reușit ieri. Pornește de acolo.',
  'Nu trebuie să-ți câștigi bucuria. Ai voie s-o primești.',
  'Un pas înapoi e uneori cel mai bun mod de a vedea drumul.',
  'Simplitatea e o formă de eleganță, și în zile, și în planuri.',
  'Azi, alege o singură prioritate și fă-i loc.',
  'Mintea liniștită vede mai limpede.',
  'Uneori cel mai productiv lucru e o plimbare scurtă.',
  'Ești autoarea zilei tale. Ce scrii azi?',
  'Bunătatea față de tine e un obicei care se exersează.',
  'Lucrurile bune cer timp. Și tu meriți timpul ăsta.',
  'Seara se strâng toate lucrurile mici făcute peste zi.',
  'Încearcă. Cel mai rău caz e că înveți ceva.',
  'Fii curioasă azi. Curiozitatea face orice zi mai ușoară.',
  'O listă scurtă terminată bate o listă lungă începută.',
  'Lasă perfecțiunea pentru altă dată. Azi e de ajuns „bine”.',
  'Fiecare dimineață vine cu o pagină albă.',
  'Uneori curajul e doar să te ridici din pat cu zâmbetul pe buze.',
  'Ce cultivi cu răbdare rămâne.',
  'Nu-ți cere azi energia de săptămâna trecută. Fiecare zi are rezerva ei.',
  'Fă un lucru frumos pentru cineva azi. Se întoarce.',
  'Speranța e un plan făcut cu inima.',
  'Bucură-te de ce ai realizat înainte să alergi după următorul lucru.',
  'O zi bună nu înseamnă o zi fără greutăți, ci una în care ai avut grijă de tine.',
  'Tu ești constanta în toate planurile tale. Ai grijă de ea.',
  'Ziua de azi e singura în care poți face ceva. Folosește-o cu drag.',
  'Ai învățat deja atât de multe. Ai încredere în drumul tău.',
  'Lucrurile dificile se fac mai bine dimineața și cu o cafea bună.',
  'Lasă loc în zi și pentru neprevăzut. De acolo vin multe bucurii.',
  'Zilele grele trec. Tu rămâi, mai puternică.',
  'Fă-ți casa, gândurile și ziua puțin mai luminoase.',
  'Nu te opri când obosești. Oprește-te când ai terminat, sau când ai nevoie de odihnă.',
  'Un obicei bun e un dar pe care ți-l faci zilnic.',
  'E frumos să ai planuri, și la fel de frumos să te bucuri de clipă.',
  'Ce faci azi pentru visul tău, oricât de puțin, contează.',
  'Fii mândră de cât de departe ai ajuns.',
  'Cea mai bună zi pentru a începe a fost ieri. A doua cea mai bună e azi.',
  'Uneori trebuie doar să închizi ochii, să respiri adânc și să mergi mai departe.',
  'Ai dreptul la o zi lentă.',
  'Încetinește. Lucrurile frumoase se văd mai bine așa.',
  'Ce ai în minte azi poate fi realitatea ta de mâine.',
  'Stabilitatea se construiește în zile liniștite, nu în salturi.',
  'Mulțumește-ți pentru tot ce ai dus până aici.',
  'Fiecare carte începe cu o pagină. Fiecare schimbare, cu o zi.',
  'Ai voie să schimbi direcția fără să-ți ceri scuze.',
  'O zi organizată lasă loc pentru mai multă bucurie.',
  'Dăruiește-ți azi cinci minute doar pentru tine.',
  'Liniștea de dimineață e un mic lux. Bucură-te de el.',
  'Ce începi cu drag se termină cu bine.',
  'Tu știi cel mai bine ce ți se potrivește.',
  'Poți face lucruri grele. Ai mai făcut.',
  'Fă ordine în gânduri. Restul urmează.',
  'Cele mai frumoase zile au de obicei un început simplu.',
  'Nu e prea târziu să faci din ziua asta una bună.',
  'Lucrul la care tot revii în gând merită o șansă.',
  'Puterea ta stă și în blândețe.',
  'Azi e suficient să fii tu.',
];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Permutare stabilă pentru un an (Fisher–Yates cu generator determinist). */
function order(year: number, n: number) {
  const idx = Array.from({ length: n }, (_, i) => i);
  let s = hash(`ora-${year}`) || 1;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx;
}

function dayOfYear(d: LocalDate) {
  const [y, m, day] = d.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, day) - Date.UTC(y, 0, 1)) / 86_400_000);
}

/** Citatul zilei: același toată ziua, altul a doua zi; nu se repetă până nu trec toate. */
export function quoteOfDay(date: LocalDate, quotes: string[] = QUOTES) {
  const year = Number(date.slice(0, 4));
  const doy = dayOfYear(date);
  const perm = order(year * 1000 + Math.floor(doy / quotes.length), quotes.length);
  return quotes[perm[doy % quotes.length]];
}
