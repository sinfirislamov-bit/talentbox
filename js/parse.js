// Разбор двух типов Excel. Работает только с массивами строк (SheetJS sheet_to_json header:1),
// поэтому одинаково запускается в браузере и в тестах на Node.

export const QUADS = [['Загадка', 'Растущая звезда', 'Звезда'], ['Дилемма', 'Основа команды', 'Высокоэффективный'], ['Неэффективный', 'Эффективный', 'Профи']];
export const SEM_CODES = ['V', 'O', 'T', 'S', 'P', 'CA', 'N', 'X'];
// Слова, которыми статус могут написать в Excel вместо кода
const STATUS_WORDS = { 'уволен': 'X', 'уволена': 'X', 'уволен(а)': 'X', 'fired': 'X', 'dismissed': 'X', 'terminated': 'X', 'left': 'X' };

// Одинаковые магазины в разных файлах называются по-разному
const STORE_ALIASES = {
  'ерв мега молл': 'ARM ERV Mega Mall Armenia',
  'erv mega mall': 'ARM ERV Mega Mall Armenia',
  'arm erv mega mall': 'ARM ERV Mega Mall Armenia'
};

export const norm = v => String(v ?? '').replace(/ /g, ' ').replace(/ё/g, 'е').replace(/Ё/g, 'Е').replace(/\s+/g, ' ').trim();
const low = v => norm(v).toLowerCase();
// Ключ человека: слова ФИО по алфавиту, чтобы «Ким Ирина» и «Ирина Ким» совпали
export const personKey = name => low(name).split(' ').filter(Boolean).sort().join(' ');
export const canonStore = s => STORE_ALIASES[low(s)] || norm(s);
export const regionOf = store => /^(uae|bhr|bahrain|ksa|qat|kwt)/i.test(store) ? 'GCC' : 'СНГ';

function isoDate(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date && !isNaN(v)) {
    const y = v.getFullYear(), m = String(v.getMonth() + 1).padStart(2, '0'), d = String(v.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof v === 'number' && v > 20000 && v < 80000) { // серийная дата Excel
    const t = new Date(Math.round((v - 25569) * 864e5));
    return t.toISOString().slice(0, 10);
  }
  const m = String(v).match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const iso = String(v).match(/^\d{4}-\d{2}-\d{2}/);
  return iso ? iso[0] : '';
}

function findHeader(rows, test, maxScan = 30) {
  for (let i = 0; i < Math.min(rows.length, maxScan); i++) if (test((rows[i] || []).map(low))) return i;
  return -1;
}
const firstIdx = (hdr, pred) => hdr.findIndex(h => h && pred(h));

// ---------- Семафор: лист «list» ----------
export function parseSemaphore(sheets) {
  const name = Object.keys(sheets).find(n => low(n) === 'list') || Object.keys(sheets).find(n => {
    const r = sheets[n]; return findHeader(r, h => h.includes('store') && h.includes('status')) >= 0;
  });
  if (!name) throw new Error('В файле семафора нет листа «list» с колонками Store и Status');
  const rows = sheets[name];
  const hi = findHeader(rows, h => h.includes('store') && h.includes('status'));
  const hdr = rows[hi].map(low);
  const col = {
    store: firstIdx(hdr, h => h === 'store'),
    position: firstIdx(hdr, h => h === 'position'),
    name: firstIdx(hdr, h => h === 'name'),
    status: firstIdx(hdr, h => h === 'status'),
    action: firstIdx(hdr, h => h === 'action'),
    date: firstIdx(hdr, h => h.startsWith('status date')),
    priority: firstIdx(hdr, h => h === 'priority'),
    comment: firstIdx(hdr, h => h === 'comment'),
    fb: firstIdx(hdr, h => h.startsWith('fb')),
    box: firstIdx(hdr, h => h.replace(/\s/g, '') === '9box')
  };
  for (const k of ['store', 'position', 'name', 'status']) if (col[k] < 0) throw new Error('Семафор: не найдена колонка ' + k);
  col.dept = col.store + 1; // колонка отдела без заголовка сразу после Store
  const asOf = isoDate((rows[0] || []).find(v => v instanceof Date || (typeof v === 'number' && v > 40000))) || '';
  const out = [], seen = {};
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const store = norm(r[col.store]);
    if (!store) continue;
    const rawName = norm(r[col.name]);
    const vacancy = !rawName || low(rawName) === 'vacancy' || low(rawName) === 'вакансия';
    let status = STATUS_WORDS[low(r[col.status])] || norm(r[col.status]).toUpperCase();
    if (!SEM_CODES.includes(status)) status = vacancy ? 'V' : '';
    const dept = norm(r[col.dept]), position = norm(r[col.position]);
    const slot = `${low(store)}|${low(dept)}|${low(position)}`;
    seen[slot] = (seen[slot] || 0) + 1;
    out.push({
      row: i + 1, store: canonStore(store), dept, position, vacancy,
      name: vacancy ? '' : rawName, key: vacancy ? '' : personKey(rawName), slot: slot + '|' + seen[slot],
      status, date: isoDate(r[col.date]), action: norm(r[col.action]), priority: norm(r[col.priority]),
      comment: norm(r[col.comment]), fb: col.fb >= 0 ? norm(r[col.fb]) : '', box: col.box >= 0 ? norm(r[col.box]) : ''
    });
  }
  return { sheet: name, asOf, rows: out };
}

// ---------- Talent Management: лист «Оценка» + блок Succession на «9Box» ----------
export function parseTalent(sheets) {
  const names = Object.keys(sheets);
  const isEval = r => findHeader(r, h => h.includes('фио') && h.some(x => x && x.startsWith('эффективность')));
  const evalName = names.find(n => low(n) === 'оценка' && isEval(sheets[n]) >= 0) || names.find(n => isEval(sheets[n]) >= 0);
  if (!evalName) throw new Error('В файле 9box нет листа с колонками «ФИО» и «Эффективность»');
  const rows = sheets[evalName];
  const hi = isEval(rows);
  const hdr = rows[hi].map(low);
  const c = {
    name: firstIdx(hdr, h => h === 'фио'),
    role: firstIdx(hdr, h => h.startsWith('должность')),
    store: firstIdx(hdr, h => h.startsWith('магазин')),
    perf: firstIdx(hdr, h => h.startsWith('эффективность')),
    integ: firstIdx(hdr, h => h.startsWith('целост')),
    rel: firstIdx(hdr, h => h.startsWith('надёж') || h.startsWith('надеж')),
    crit: ['01', '02', '03', '04', '05'].map(p => firstIdx(hdr, h => h.startsWith(p))),
    score: firstIdx(hdr, h => h.startsWith('балл')),
    pot: firstIdx(hdr, h => h === 'потенциал'),
    quad: firstIdx(hdr, h => h.startsWith('9box'))
  };
  for (const k of ['name', 'store', 'perf', 'quad']) if (c[k] < 0) throw new Error('9box: не найдена колонка ' + k);
  const lvl = v => { const s = low(v); return s.startsWith('выс') ? 'В' : s.startsWith('сред') ? 'С' : s.startsWith('низ') ? 'Н' : ''; };
  const yes = v => /^(да|yes)$/i.test(norm(v));
  const out = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const name = norm(r[c.name]);
    if (!name || /^\d+$/.test(name)) continue;
    const quadRaw = norm(r[c.quad]);
    const quad = quadRaw.replace(/⛔/g, '').trim();
    const flat = QUADS.flat();
    out.push({
      row: i + 1, name, key: personKey(name), role: norm(r[c.role]), store: canonStore(r[c.store]),
      perf: lvl(r[c.perf]), integ: yes(r[c.integ]), rel: yes(r[c.rel]),
      gate: yes(r[c.integ]) && yes(r[c.rel]),
      crit: c.crit.map(ix => ix >= 0 && r[ix] != null && r[ix] !== '' ? Number(r[ix]) : null),
      score: c.score >= 0 && r[c.score] != null ? Math.round(Number(r[c.score]) * 100) / 100 : null,
      pot: lvl(r[c.pot]), quad: flat.includes(quad) ? quad : ''
    });
  }
  // Succession / Next Me
  const next = {};
  for (const n of names) {
    const r = sheets[n];
    const h = findHeader(r, x => x.includes('фио') && x.some(y => y && y.startsWith('9box позиция')), 80);
    if (h < 0) continue;
    const hd = r[h].map(low);
    const s = {
      name: firstIdx(hd, x => x === 'фио'), target: firstIdx(hd, x => x.startsWith('следующая роль')),
      steps: firstIdx(hd, x => x.startsWith('шаги развития')), ready: firstIdx(hd, x => x.startsWith('готовность')),
      review: firstIdx(hd, x => x.startsWith('дата пересмотра')), advice: firstIdx(hd, x => x.startsWith('рекомендация'))
    };
    for (let i = h + 1; i < r.length; i++) {
      const nm = norm((r[i] || [])[s.name]);
      if (!nm) continue;
      const g = ix => ix >= 0 ? norm(r[i][ix]) : '';
      next[personKey(nm)] = { target: g(s.target), steps: g(s.steps), ready: g(s.ready), review: isoDate(r[i][s.review]) || g(s.review), advice: g(s.advice) };
    }
    break;
  }
  return { sheet: evalName, rows: out, next };
}

// ---------- Сведение двух файлов ----------
// hash(text) → hex; передаётся снаружи (crypto.subtle в браузере, node:crypto в тестах)
export async function buildDataset(sem, tm, salt, hash) {
  const code = async (prefix, key) => prefix + '-' + (await hash(salt + '|' + key)).slice(0, 10);
  const people = new Map(); // key → запись
  const report = { semRows: sem ? sem.rows.length : 0, vacancies: 0, semPeople: 0, tmRows: tm ? tm.rows.length : 0, matched: 0, semOnly: [], tmOnly: [], unknownStatus: 0, nextRows: tm ? Object.keys(tm.next).length : 0 };
  const records = [];
  if (sem) for (const s of sem.rows) {
    if (s.vacancy) {
      report.vacancies++;
      records.push({ code: await code('V', s.slot), kind: 'vacancy', name: '', store: s.store, dept: s.dept, role: s.position, region: regionOf(s.store),
        sem: { status: 'V', date: s.date, action: s.action, priority: s.priority, comment: s.comment }, tm: null, next: null });
      continue;
    }
    report.semPeople++;
    if (!s.status) report.unknownStatus++;
    const rec = { code: await code('E', s.key), kind: 'person', name: s.name, key: s.key, store: s.store, dept: s.dept, role: s.position, region: regionOf(s.store),
      sem: { status: s.status, date: s.date, action: s.action, priority: s.priority, comment: s.comment }, tm: null, next: null };
    people.set(s.key, rec); records.push(rec);
  }
  if (tm) for (const t of tm.rows) {
    let rec = people.get(t.key);
    const tmData = { perf: t.perf, integ: t.integ, rel: t.rel, gate: t.gate, crit: t.crit, score: t.score, pot: t.pot, quad: t.quad };
    const nx = tm.next[t.key] || null;
    if (rec) { report.matched++; rec.tm = tmData; rec.next = nx; rec.tmRole = t.role; continue; }
    if (sem) report.tmOnly.push(t.name);
    rec = { code: await code('E', t.key), kind: 'person', name: t.name, key: t.key, store: t.store, dept: '', role: t.role, region: regionOf(t.store),
      sem: null, tm: tmData, next: nx };
    people.set(t.key, rec); records.push(rec);
  }
  if (tm) for (const r of records) if (r.kind === 'person' && !r.tm && sem) report.semOnly.push(r.name);
  return { records, report, asOf: sem ? sem.asOf : '' };
}
