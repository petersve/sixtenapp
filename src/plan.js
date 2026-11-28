// Planlogik: vad ska göras per dag, vad är gjort, missat eller räddat (joker). Ren funktion utan DOM.
// items: [{key, date, moduleId, title, kind:'pass'|'test'|'paper'|'grade', label}]
// sessions: [{module_id, type, d}] – type 'pass' | 'pass-avbrutet' | 'quiz' | 'test'
// results: [{module_id}] – betyg inlagt

export const RESCUE_DAYS = 2;      // en missad dag får räddas inom så många dagar
export const JOKERS_PER_MONTH = 1; // antal räddningar per kalendermånad utan att veckan faller
export const PASS_MIN = 0.6;       // andel rätt på automatiskt rättade frågor för att ett pass ska räknas
export const RULES_V2_FROM = '2026-10-30'; // ett räknat pass per ämne och dag, första passet gäller, minst 6 min
export const PASS_MIN_SECS = 360;          // gällde 30/10–8/11, ersatt av gissningsspärr
export const RULES_V3_FROM = '2026-11-08';  // ingen minimitid; gissningsspärr per fråga; 70 % rätt
export const PASS_MIN_V3 = 0.7;
export const MAX_GUESSES = 2;
export const MAX_ATTEMPTS = 2;              // fullföljda försök per ämne och dag; det första som klarar gränsen räknas. Avbrutna räknas inte.               // fler snabbgissningar än så i ett pass = räknas inte
export const minAnswerMs = q => Math.min(3500, 1200 + 20 * String(q || '').length); // tid det tar att läsa frågan
export const TEST_MIN = 0.5;       // andel rätt för att ett övningsprov ska räknas
export const PREP_MIN = 0.8;       // andel gröna kort dagen före provet = "preppen var grön"

// Bonusmodell (kr/månad). Max = FLOOR + PROCESS + RESULT + 4 veckor lektioner = 3 000.
export const BONUS = { FLOOR: 500, PROCESS: 1500, YELLOW_PENALTY: 100, RESULT: 700, LECTURES: 300, LECTURE_WEEK: 75, LECTURE_GOAL: 4 };
export const LECTURE_MIN_SEC = 1200;   // en lektion räknas från 20 min
export const LECTURE_REVIEW_DAYS = 1;  // ...och om frågorna är svarade senast dagen efter
export const lectureWeekAmount = n => n >= 4 ? 75 : n === 3 ? 50 : n === 2 ? 25 : 0;
export const GRADE_ORD = { F: 0, E: 1, D: 2, C: 3, B: 4, A: 5 };

// Månadsutfall. weeks: veckor vars start ligger i månaden (från weekReport). exams: [{title, grade|null, goal|null, prep: {green,total}|null}].
// lectureWeeks: [{week, start, end, n}] – genomförda lektioner per vecka i månaden.
// Returnerar {floor, process, result, lectures, total, max, pending, weekAmount, rows}
// opts.comeback: allt som gick att ta igen är gjort och månadens sista två veckor är gröna/gula → röda veckor betalas som gula.
export function monthBonus(weeks, exams, todayStr, lectureWeeks = [], opts = {}) {
  const n = weeks.length || 1; const weekAmount = Math.round(BONUS.PROCESS / n);
  let process = 0; const rows = [];
  for (const w of weeks) {
    const amt = w.light === 'green' ? weekAmount : w.light === 'yellow' || (opts.comeback && w.light === 'red') ? weekAmount - BONUS.YELLOW_PENALTY : 0;
    const finished = w.end < todayStr || w.light === 'green' || w.light === 'yellow' || w.light === 'red';
    process += amt; rows.push({ kind: 'week', week: w.week, light: w.light, amount: amt, pending: !finished, comeback: !!(opts.comeback && w.light === 'red') });
  }
  const finishedWeeks = weeks.filter(w => w.light !== 'open' && w.light !== 'grey');
  const greenWeeks = finishedWeeks.filter(w => w.light === 'green' || w.light === 'yellow').length;
  let result = 0, pending = false;
  const graded = exams.filter(e => e.goal);
  if (graded.length) {
    const share = BONUS.RESULT / graded.length;
    for (const e of graded) {
      if (!e.grade) { pending = true; rows.push({ kind: 'exam', title: e.title, amount: 0, pending: true }); continue; }
      const hit = GRADE_ORD[e.grade] >= GRADE_ORD[e.goal]; const prepOk = e.prep && e.prep.total && e.prep.green / e.prep.total >= PREP_MIN;
      const amt = hit ? share : prepOk ? share / 2 : 0; result += amt;
      rows.push({ kind: 'exam', title: e.title, amount: Math.round(amt), hit, prepOk, grade: e.grade, goal: e.goal });
    }
  } else if (weeks.length) {
    result = finishedWeeks.length ? BONUS.RESULT * greenWeeks / finishedWeeks.length : 0;
    if (finishedWeeks.length < weeks.length) pending = true;
    rows.push({ kind: 'noexam', amount: Math.round(result), green: greenWeeks, total: finishedWeeks.length });
  }
  let lectures = 0;
  for (const lw of lectureWeeks) { const amt = lectureWeekAmount(lw.n); lectures += amt; rows.push({ kind: 'lectures', week: lw.week, start: lw.start, end: lw.end, n: lw.n, amount: amt, pending: lw.end >= todayStr }); }
  lectures = Math.min(lectures, BONUS.LECTURES);
  const total = Math.round(BONUS.FLOOR + process + result + lectures);
  return { floor: BONUS.FLOOR, process, result: Math.round(result), lectures, total, max: BONUS.FLOOR + BONUS.PROCESS + BONUS.RESULT + BONUS.LECTURES, pending: pending || weeks.some(w => w.light === 'open'), weekAmount, rows };
}

// Räknas passet/provet mot planen? Gamla sessioner utan detaljer räknas (de loggades innan regeln fanns).
export function counts(s) {
  if (s.type === 'pass' && s.d >= RULES_V2_FROM) return !!(s.detail && s.detail.counted);
  if (s.type === 'pass') {
    const a = s.detail && s.detail.auto;
    if (a) return a.total === 0 ? false : a.score / a.total >= PASS_MIN;
    return true; // pass loggade innan 60 %-regeln (25/10) räknas som förut
  }
  if (s.type === 'test') {
    if (s.detail && s.detail.paper) return true;
    return !s.max || s.score / s.max >= TEST_MIN;
  }
  return false;
}

// Datum räknas i UTC så att 'YYYY-MM-DD' aldrig glider en dag i svensk tidszon.
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const isoWeek = d => { const x = new Date(d + 'T00:00:00Z'); const day = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - day + 3); const y = x.getUTCFullYear(); const jan4 = new Date(Date.UTC(y, 0, 4)); const w = 1 + Math.round(((x - jan4) / 86400e3 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7); return `${y}-W${String(w).padStart(2, '0')}`; };
export const weekStart = d => { const x = new Date(d + 'T00:00:00Z'); const day = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - day); return x.toISOString().slice(0, 10); };

// Bygg planposter från modulerna (modules_list med plan) och passerade prov utan betyg.
export function buildItems(mods, results, todayStr, snoozes = []) {
  const items = [];
  for (const m of mods) {
    if (!m.has_content) continue;
    const plan = m.plan || [];
    for (const p of plan) {
      let passN = 0;
      for (const it of p.items) {
        const isTest = /övningsprov|diagnos/i.test(it) || m.kind === 'diagnos';
        // Övningar utanför appen (papper, Pocket, med förälder) kan appen inte registrera: visas men räknas inte i veckan
        // Utanför appen: papper, Pocket, med förälder, och övningsprov i matte (görs på papper). Förälder rättar och godkänner.
        const paperTest = isTest && m.subject === 'Matematik' && m.kind !== 'diagnos';
        const offline = paperTest || (!isTest && /papper|pocket|förälder|middagsdiskussion/i.test(it));
        const kind = m.kind === 'diagnos' ? 'paper' : offline ? 'offline' : isTest ? 'test' : 'pass';
        const key = `${m.id}:${p.date}:${kind}:${kind === 'pass' ? passN++ : 0}`;
        items.push({ key, date: p.date, moduleId: m.id, title: `${m.subject}: ${m.title}`, kind, label: paperTest ? `📝 ${it} på papper` : it, isTest: paperTest, examDate: m.exam_date });
      }
    }
    if (m.kind === 'diagnos' && !plan.length && m.exam_date) items.push({ key: `${m.id}:${m.exam_date}:paper:0`, date: m.exam_date, moduleId: m.id, title: `${m.subject}: ${m.title}`, kind: 'paper', label: 'Gör diagnosen (40 min)' });
  }
  // betyg på passerade prov (inte diagnoser)
  for (const m of mods) {
    if (!m.exam_date || m.exam_date >= todayStr || m.kind === 'diagnos') continue;
    if (results.some(r => r.module_id === m.id)) continue;
    const sn = snoozes.find(s => s.module_id === m.id);
    const due = sn && sn.until > addDays(m.exam_date, 7) ? sn.until : addDays(m.exam_date, 7);
    items.push({ key: `${m.id}:grade`, date: due, moduleId: m.id, title: `${m.subject}: ${m.title}`, kind: 'grade', label: sn ? 'Fått tillbaka provet? Lägg in betyget' : 'Lägg in betyget du fick', snoozed: !!sn });
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

// Matcha planposter mot sessions. Returnerar items med status: done | rescued | missed | open | future, och doneDay.
export const CATCHUP_FROM = '2026-11-01'; // att ta igen gäller missade punkter från november
export const OFFLINE_FROM = '2026-11-18'; // godkännandeflödet finns från detta datum; äldre pappers-/Pocket-punkter räknas inte
export function evaluate(items, sessions, results, todayStr, checks = []) {
  const pool = sessions.filter(s => (s.type === 'pass' || s.type === 'test') && counts(s)).map(s => ({ ...s, used: false })).sort((a, b) => a.d.localeCompare(b.d));
  const out = items.map(it => ({ ...it }));
  // först: poster i datumordning, varje tar den tidigaste passande oanvända sessionen inom [date-7, date+RESCUE]
  for (const it of out) {
    if (it.kind === 'offline') {
      if (it.date < OFFLINE_FROM) { it.status = 'past'; continue; }
      const ch = checks.find(c => c.item_key === it.key); it.check = ch || null;
      if (ch && ch.status === 'pending') { it.status = 'pending'; continue; }
      if (ch && ch.status === 'approved' && (!it.isTest || !ch.max || ch.score / ch.max >= TEST_MIN)) {
        it.doneDay = ch.submitted_day; it.status = ch.submitted_day <= it.date ? 'done' : ch.submitted_day <= addDays(it.date, RESCUE_DAYS) ? 'rescued' : 'missed'; continue;
      }
      it.status = it.date > todayStr ? 'future' : it.date === todayStr ? 'open' : (addDays(it.date, RESCUE_DAYS) >= todayStr ? 'late' : 'missed'); continue;
    }
    if (it.kind === 'grade') { const r = results.find(x => x.module_id === it.moduleId); it.status = r ? 'done' : it.date > todayStr ? 'future' : it.date < addDays(todayStr, -RESCUE_DAYS) ? 'missed' : 'open'; continue; }
    it.want = it.kind === 'pass' ? 'pass' : 'test'; it.status = null;
  }
  const open = out.filter(it => it.want && it.status === null);
  const take = (it, lo, hi) => { const c = pool.find(s => !s.used && s.module_id === it.moduleId && s.type === it.want && s.d >= lo && s.d <= hi); if (c) { c.used = true; it.doneDay = c.d; } return !!c; };
  // 1) i tid eller räddat: sessioner från punktens dag till dag+RESCUE
  for (const it of open) if (take(it, it.date, addDays(it.date, RESCUE_DAYS))) it.status = it.doneDay <= it.date ? 'done' : 'rescued';
  // 2) i förväg för punkter som redan passerat (sessionerna ligger i det förflutna och krockar inte med att ta igen)
  for (const it of open) if (it.status === null && it.date <= todayStr && take(it, addDays(it.date, -7), addDays(it.date, -1))) it.status = 'done';
  // 3) ta igen: missade pass (från november) i ämnen vars prov inte har varit, med sessioner efter räddningsfönstret fram till provdagen (gult, ingen joker)
  for (const it of open) if (it.status === null && it.want === 'pass' && it.date >= CATCHUP_FROM && it.examDate && it.examDate >= it.date && addDays(it.date, RESCUE_DAYS) < todayStr && take(it, addDays(it.date, RESCUE_DAYS + 1), it.examDate)) it.status = 'caught';
  // 4) i förväg för kommande punkter, med det som blir över
  for (const it of open) if (it.status === null && take(it, addDays(it.date, -7), addDays(it.date, -1))) it.status = 'done';
  for (const it of open) if (it.status === null) it.status = it.date > todayStr ? 'future' : it.date === todayStr ? 'open' : (addDays(it.date, RESCUE_DAYS) >= todayStr ? 'late' : 'missed');
  for (const it of open) delete it.want;
  return out;
}

// Kvar att ta igen i ett ämne: missade eller sena pass vars prov inte har varit.
export function backlog(evaluated, moduleId, todayStr) {
  return evaluated.filter(i => i.moduleId === moduleId && i.kind === 'pass' && (i.status === 'late' || (i.status === 'missed' && i.date >= CATCHUP_FROM && i.examDate && i.examDate >= todayStr && i.examDate >= i.date))).length;
}

// Veckorapport: per ISO-vecka → {week, start, items, done, total, jokersUsed, missed, light:'green'|'yellow'|'red'|'grey'|'open'}
export function weekReport(evaluated, todayStr) {
  const byWeek = new Map();
  for (const it of evaluated) { if (it.status === 'past') continue; const w = isoWeek(it.date); if (!byWeek.has(w)) byWeek.set(w, { week: w, start: weekStart(it.date), items: [] }); byWeek.get(w).items.push(it); }
  const jokersByMonth = new Map();
  const weeks = [...byWeek.values()].sort((a, b) => a.start.localeCompare(b.start));
  for (const w of weeks) {
    w.total = w.items.length;
    w.done = w.items.filter(i => i.status === 'done').length;
    w.rescued = w.items.filter(i => i.status === 'rescued');
    w.missed = w.items.filter(i => i.status === 'missed').length;
    w.caught = w.items.filter(i => i.status === 'caught').length;
    w.pending = w.items.filter(i => i.status === 'pending').length;
    w.open = w.items.filter(i => i.status === 'open' || i.status === 'late' || i.status === 'future').length;
    // jokrar per månad (veckans startmånad)
    const month = w.start.slice(0, 7); const used = jokersByMonth.get(month) || 0;
    w.jokersUsed = w.rescued.length; w.jokersOver = Math.min(w.rescued.length, Math.max(0, used + w.rescued.length - JOKERS_PER_MONTH)); // bara veckans egna räddningar kan gå över jokersByMonth.set(month, used + w.rescued.length);
    const weekEnd = addDays(w.start, 6);
    if (w.total === 0) w.light = 'grey';
    else if (w.missed > 0 || w.jokersOver > 0) w.light = 'red';
    else if (w.open > 0) w.light = weekEnd < todayStr ? 'red' : 'open';
    else if (w.pending > 0) w.light = 'open'; // väntar på att förälder rättar
    else if (w.rescued.length > 0 || w.caught > 0) w.light = 'yellow';
    else w.light = 'green';
    w.pct = w.total ? Math.round((w.done + w.rescued.length + w.caught) / w.total * 100) : 0;
    w.end = weekEnd;
  }
  return weeks;
}
