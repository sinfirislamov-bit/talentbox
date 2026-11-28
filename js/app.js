import { firebaseConfig } from './config.js?v=7';
import { QUADS, SEM_CODES, parseSemaphore, parseTalent, buildDataset } from './parse.js?v=7';

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROLE_RU = { admin: 'админ', hrbp: 'HR BP / Area', director: 'директор', viewer: 'просмотр' };
const ERR_RU = {
  'auth/invalid-credential': 'Неверный email или пароль.',
  'auth/invalid-email': 'Проверьте email.',
  'auth/user-disabled': 'Учётная запись отключена.',
  'auth/too-many-requests': 'Слишком много попыток. Подождите несколько минут.',
  'auth/network-request-failed': 'Нет связи с сервером. Проверьте интернет.',
  'auth/missing-password': 'Введите пароль.',
  'auth/configuration-not-found': 'Вход по email и паролю ещё не включён в Firebase (Authentication → Sign-in method).',
  'auth/operation-not-allowed': 'Вход по email и паролю выключен в Firebase.'
};
const ST = {
  V: ['Вакансия', '#f3dfb4', '#6e4f12', '#e9c77f'], O: ['Онбординг', '#dce8f2', '#2f4a63', '#9fbfda'], T: ['Обучение', '#e6eef6', '#2f4a63', '#c6dcea'],
  S: ['Готов к переходу', '#cfe6dc', '#1f5a47', '#5fa88f'], P: ['Продуктивен', '#d9ece3', '#2c5b49', '#a3d0bf'], CA: ['Вмешательство', '#f2cfc1', '#8a3c22', '#e3a48c'],
  N: ['Норминг', '#eadcec', '#5b3a60', '#c9a9cc'], X: ['Уволен', '#e4e2dc', '#4f4e48', '#8a877d']
};
const NONE = ['не задан', 'rgba(43,42,39,.07)', '#6b6961', 'rgba(43,42,39,.22)'];
const ZONE = [['y', 'g', 'g'], ['r', 'y', 'g'], ['r', 'r', 'y']];
const ZBG = { g: 'rgba(207,230,220,.75)', y: 'rgba(243,226,186,.6)', r: 'rgba(242,207,193,.65)' };
const RED = new Set(['Неэффективный', 'Эффективный', 'Дилемма']);
const LV = { 'В': 'Высокий', 'С': 'Средний', 'Н': 'Низкий' };
const CRIT = ['Обучаемость', 'Амбициозность', 'Влияние', 'Системность', 'Осознанность'];
const PLAN_STATUS = ['Не начато', 'В работе', 'На контроле', 'Завершено'];
const NAMES_KEY = 'tb-names-v1';
const today = () => new Date().toISOString().slice(0, 10);
const fmt = d => d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(2, 4) : '—';
const daysSince = d => d ? Math.round((Date.now() - new Date(d + 'T00:00:00')) / 864e5) : null;
const configured = Object.values(firebaseConfig).every(Boolean);

let auth, db, fb = {};
let profile = null;
const S = { view: 'today', data: [], loaded: false, sel: null, ptab: 'sem', hist: {}, f: { q: '', region: '', store: '', role: '', quad: '', sem: '' }, mode: 'priority', store: '', names: loadNames(), showNames: true, imp: null };

function loadNames() { try { return JSON.parse(localStorage.getItem(NAMES_KEY) || '{}'); } catch { return {}; } }
function saveNames(map) { try { localStorage.setItem(NAMES_KEY, JSON.stringify(map)); } catch { /* хранилище недоступно */ } }
const nameOf = e => e.name || S.names[e.code] || '';
const label = e => e.kind === 'vacancy' ? 'Вакансия' : (S.showNames && nameOf(e)) || e.code;
const canEdit = () => ['admin', 'hrbp', 'director'].includes(profile?.role);

function show(id) { for (const s of ['login', 'noAccess', 'app']) $(s).hidden = s !== id; }
function msg(text, kind = 'err') { const m = $('loginMsg'); m.textContent = text; m.className = 'msg ' + kind; m.hidden = !text; }
let toastT;
function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => el.hidden = true, 2600); }

// ---------------- Вход ----------------
async function boot() {
  if (!configured) { $('setupMsg').hidden = false; $('loginBtn').disabled = true; $('resetBtn').disabled = true; return; }
  const base = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const [{ initializeApp }, A, F] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
  const app = initializeApp(firebaseConfig);
  auth = A.getAuth(app); db = F.getFirestore(app); fb = { ...A, ...F };
  await A.setPersistence(auth, A.browserSessionPersistence);
  A.onAuthStateChanged(auth, onUser);
}

async function onUser(user) {
  if (!user) { profile = null; show('login'); return; }
  try {
    const snap = await fb.getDoc(fb.doc(db, 'users', user.uid));
    if (!snap.exists() || !snap.data().role) { $('noAccessEmail').textContent = user.email; $('noAccessUid').value = user.uid; show('noAccess'); return; }
    profile = { uid: user.uid, email: user.email, stores: [], ...snap.data() };
    startApp();
  } catch (e) { msg('Не удалось загрузить профиль: ' + (e.code || e.message)); show('login'); }
}

$('loginForm').addEventListener('submit', async ev => {
  ev.preventDefault(); msg(''); $('loginBtn').disabled = true;
  try { await fb.signInWithEmailAndPassword(auth, $('email').value.trim(), $('password').value); }
  catch (e) { msg(ERR_RU[e.code] || 'Не удалось войти: ' + e.code); }
  finally { $('loginBtn').disabled = false; }
});
$('resetBtn').addEventListener('click', async () => {
  const email = $('email').value.trim();
  if (!email) return msg('Введите email, и мы пришлём ссылку для сброса пароля.', 'warn');
  try { await fb.sendPasswordResetEmail(auth, email); msg('Если такой пользователь есть, письмо со ссылкой уже отправлено.', 'ok'); }
  catch (e) { msg(ERR_RU[e.code] || 'Не удалось отправить письмо: ' + e.code); }
});
$('recheckBtn').addEventListener('click', () => auth.currentUser && onUser(auth.currentUser));
document.querySelectorAll('[data-logout]').forEach(b => b.addEventListener('click', () => fb.signOut(auth)));

// ---------------- Данные ----------------
async function loadData() {
  const col = fb.collection(db, 'employees');
  let docs = [];
  if (profile.role === 'admin') docs = (await fb.getDocs(col)).docs;
  else {
    const stores = (profile.stores || []).filter(Boolean);
    for (let i = 0; i < stores.length; i += 30) docs.push(...(await fb.getDocs(fb.query(col, fb.where('store', 'in', stores.slice(i, i + 30))))).docs);
  }
  S.data = docs.map(d => d.data());
  S.loaded = true;
}

async function loadHistory(code) {
  const q = fb.query(fb.collection(db, 'employees', code, 'history'), fb.orderBy('at', 'desc'), fb.limit(50));
  S.hist[code] = (await fb.getDocs(q)).docs.map(d => d.data());
}

const curSem = e => e.sem?.status || '';
const planOf = e => e.plan || {};
const overdue = e => { const p = planOf(e); return !!p.followUp && p.status !== 'Завершено' && p.followUp < today(); };
function cat(e) { const p = planOf(e); return { gate: !!e.tm && !e.tm.gate, red: !!e.tm && RED.has(e.tm.quad), hipo: e.tm?.pot === 'В', next: !!(e.next && (e.next.target || e.next.advice)), pip: !!p.pip, pool: !!p.pool, ca: curSem(e) === 'CA' }; }

const active = e => curSem(e) !== 'X';
function filtered(list = S.data.filter(e => e.kind === 'person')) {
  const f = S.f, q = f.q.toLowerCase();
  return list.filter(e => (f.sem === 'X' || active(e)) && (!f.region || e.region === f.region) && (!f.store || e.store === f.store) && (!f.role || e.role === f.role)
    && (!f.quad || e.tm?.quad === f.quad) && (!f.sem || (f.sem === '—' ? !curSem(e) : curSem(e) === f.sem))
    && (!q || [label(e), e.code, e.store, e.role, e.tm?.quad, e.region].join(' ').toLowerCase().includes(q)));
}

// ---------------- Приложение ----------------
const VIEWS = {
  today: ['Сегодня', 'что требует внимания'], semafor: ['Семафор', 'статусы позиций по магазинам'], stores: ['Магазины', 'штатная матрица и история статусов'],
  ninebox: ['9-box', 'финальные оценки Talent Review'], people: ['Сотрудники', 'оценки и статусы семафора'], next: ['Next Me', 'кандидаты в преемники'],
  cycle: ['Между циклами', 'план сопровождения'], import: ['Загрузка Excel', 'файлы читаются только в этом браузере']
};

async function startApp() {
  $('avatar').textContent = (profile.email || '?').slice(0, 2).toUpperCase();
  $('meLine').textContent = profile.email + ' · ' + (ROLE_RU[profile.role] || profile.role);
  document.querySelectorAll('[data-admin]').forEach(el => el.hidden = profile.role !== 'admin');
  document.querySelectorAll('#nav [data-view]').forEach(b => b.onclick = () => go(b.dataset.view));
  show('app');
  $('view').innerHTML = '<p class="foot" style="margin:20px 8px">Загружаю данные…</p>';
  try { await loadData(); } catch (e) { $('view').innerHTML = `<div class="msg err" style="margin-top:20px">Не удалось загрузить данные: ${esc(e.code || e.message)}. Проверьте, что правила Firestore опубликованы.</div>`; return; }
  const h = location.hash.slice(1);
  go(h in VIEWS ? h : (S.data.length ? 'today' : profile.role === 'admin' ? 'import' : 'today'));
}

function go(view) {
  if (view === 'import' && profile.role !== 'admin') view = 'today';
  S.view = view; S.animate = true; history.replaceState(null, '', '#' + view);
  document.querySelectorAll('#nav [data-view]').forEach(b => b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  render();
}

function render() {
  const [t, sub] = VIEWS[S.view];
  const hasNames = Object.keys(S.names).length > 0 || S.data.some(e => e.name);
  const head = `<div class="headrow"><div class="head">${esc(t)}<span>${esc(sub)}</span></div>
    ${hasNames && S.view !== 'import' ? `<label class="switch"><input type="checkbox" data-act="names" ${S.showNames ? 'checked' : ''}> показывать ФИО</label>` : ''}</div>`;
  let body;
  if (!S.data.length && S.view !== 'import') body = `<div class="card glass"><span class="pill">нет данных</span><p class="foot" style="margin:10px 0 0">${profile.role === 'admin' ? 'Загрузите семафор и 9box в разделе «Загрузка».' : 'Администратор ещё не загрузил данные по вашим магазинам.'}</p></div>`;
  else body = ({ today: vToday, semafor: vSemafor, stores: vStores, ninebox: vNinebox, people: vPeople, next: vNext, cycle: vCycle, import: vImport })[S.view]();
  $('view').innerHTML = head + body;
  if (S.animate) { S.animate = false; staggerIn($('view')); }
  renderPanel();
}

// Каскадное появление карточек и строк, как в прототипе: только при смене экрана
const ENTER_SEL = '.headrow, .filters, .stat, .glass, .row, .cell, .pills';
function staggerIn(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  [...root.querySelectorAll(ENTER_SEL)].filter(el => !el.parentElement.closest('.enter-group')).slice(0, 40)
    .forEach((el, i) => { el.style.setProperty('--d', Math.min(i * 45, 650) + 'ms'); el.classList.add(el.matches('.glass:not(.row), .stat, .cell') ? 'enter-card' : 'enter-row'); });
}

// --- общие куски ---
const chip = code => { const s = code ? [code, ...ST[code]] : ['—', ...NONE]; return `<span class="chip" style="background:${s[2]};color:${s[3]}">${esc(s[0] === '—' ? 'не задан' : s[0] + ' · ' + s[1])}</span>`; };
const dot = code => `<span class="dot" style="background:${(ST[code] || NONE)[3]}"></span>`;
const opts = (vals, cur, all) => `<option value="">${esc(all)}</option>` + vals.map(v => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
const uniq = a => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y, 'ru'));

function filterBar() {
  const P = S.data.filter(e => e.kind === 'person'), f = S.f;
  return `<div class="filters">
    <input type="search" data-f="q" value="${esc(f.q)}" placeholder="Поиск: имя, код, магазин, должность" aria-label="Поиск">
    <select data-f="region" aria-label="Регион">${opts(uniq(P.map(e => e.region)), f.region, 'Все регионы')}</select>
    <select data-f="store" aria-label="Магазин">${opts(uniq(P.map(e => e.store)), f.store, 'Все магазины')}</select>
    <select data-f="role" aria-label="Должность">${opts(uniq(P.map(e => e.role)), f.role, 'Все должности')}</select>
    <select data-f="quad" aria-label="Квадрат">${opts(QUADS.flat(), f.quad, 'Все квадраты')}</select>
    <select data-f="sem" aria-label="Семафор"><option value="">Все статусы семафора</option>${SEM_CODES.map(k => `<option value="${k}" ${f.sem === k ? 'selected' : ''}>${k} · ${ST[k][0]}</option>`).join('')}<option value="—" ${f.sem === '—' ? 'selected' : ''}>Статус не задан</option></select>
    <button class="btn ghost sm" data-act="reset">Сбросить</button>
    <button class="btn sm" data-act="csv">CSV</button>
  </div>`;
}

function stats(list) {
  const k = [[list.length, 'В выборке'], [new Set(list.map(e => e.store)).size, 'Магазинов'], [list.filter(e => e.tm && !e.tm.gate).length, 'Gate = НЕТ', 'rust'],
    [list.filter(e => e.tm?.pot === 'В').length, 'Высокий потенциал', 'green'], [list.filter(e => cat(e).next).length, 'Next Me', 'green'], [list.filter(e => curSem(e) === 'CA').length, 'Семафор CA', 'rust']];
  return `<div class="stats">${k.map(([v, t, c]) => `<div class="stat glass"><b class="${c || ''}">${v}</b><span>${t}</span></div>`).join('')}</div>`;
}

function table(list, tall) {
  if (!list.length) return '<p class="foot" style="margin:12px 8px">Нет сотрудников по выбранным фильтрам.</p>';
  return `<div class="glass tablebox"><div class="tscroll" style="max-height:${tall ? '70vh' : '420px'}"><table>
    <thead><tr><th>Сотрудник</th><th>Магазин</th><th>Должность</th><th>Результат</th><th>Потенциал</th><th>Балл</th><th>9-box</th><th>Gate</th><th>Семафор</th></tr></thead>
    <tbody>${list.map(e => `<tr data-open="${esc(e.code)}" class="${S.sel === e.code ? 'sel' : ''}" tabindex="0">
      <td class="nm">${esc(label(e))}</td><td>${esc(e.store)}</td><td>${esc(e.role)}</td><td>${esc(LV[e.tm?.perf] || '—')}</td><td>${esc(LV[e.tm?.pot] || '—')}</td>
      <td>${e.tm?.score != null ? esc(e.tm.score.toFixed(2).replace('.', ',')) : '—'}</td><td>${esc(e.tm?.quad || '—')}</td>
      <td class="${e.tm ? (e.tm.gate ? 'green' : 'rust') : ''}">${e.tm ? (e.tm.gate ? 'Да' : 'НЕТ') : '—'}</td><td>${chip(curSem(e))}</td></tr>`).join('')}</tbody></table></div></div>`;
}

// --- экраны ---
function vToday() {
  const P = S.data.filter(e => e.kind === 'person' && active(e)), V = S.data.filter(e => curSem(e) === 'V');
  const pos = S.data.filter(e => e.sem && active(e)).length, deficit = pos ? Math.round(V.length / pos * 100) : 0;
  const urgent = [...S.data.filter(e => curSem(e) === 'CA'), ...V.filter(e => daysSince(e.sem?.date) > 60), ...P.filter(overdue)];
  const tmP = P.filter(e => e.tm);
  return `<div class="grid3">
    <section><div class="lbl">Требует реакции · ${urgent.length}</div>
      ${urgent.length ? urgent.slice(0, 12).map(e => `<button class="row glass" data-open="${esc(e.code)}">${dot(curSem(e))}<span class="grow"><b>${esc(label(e))}</b><small>${esc(e.store)} · ${esc(e.role)}${e.sem?.action ? ' · ' + esc(e.sem.action) : ''}</small></span><span class="meta">${curSem(e) === 'V' ? esc(daysSince(e.sem.date)) + ' дн' : overdue(e) && curSem(e) !== 'CA' ? 'сверка' : esc(curSem(e))}</span></button>`).join('') : '<p class="foot">Срочного нет.</p>'}
    </section>
    <section><div class="lbl">Семафор</div>
      <div class="hero glass"><div class="ht">Дефицит по сети</div><div class="hn"><span>Позиций <b>${pos}</b></span><span>Вакансий <b>${V.length}</b></span><em>${deficit}<i>%</i></em></div>${segbar(S.data.filter(e => e.sem && active(e)))}</div>
      <button class="btn ghost" data-go="semafor">Открыть семафор</button>
    </section>
    <section><div class="lbl">Таланты</div>
      <div class="hero glass"><div class="ht">Gate не пройден</div><div class="hn"><span>Оценено <b>${tmP.length}</b></span><em>${tmP.filter(e => !e.tm.gate).length}<i>чел</i></em></div></div>
      <div class="list glass">
        <button data-go="ninebox"><span>Красная зона 9-box</span><b class="rust">${tmP.filter(e => RED.has(e.tm.quad)).length}</b></button>
        <button data-go="people"><span>Высокий потенциал</span><b>${tmP.filter(e => e.tm.pot === 'В').length}</b></button>
        <button data-go="next"><span>Next Me</span><b>${P.filter(e => cat(e).next).length}</b></button>
        <button data-go="cycle"><span>Сверка просрочена</span><b class="rust">${P.filter(overdue).length}</b></button>
      </div>
    </section></div>`;
}

function segbar(list) {
  const n = list.length || 1, by = {};
  list.forEach(e => { const k = curSem(e) || '—'; by[k] = (by[k] || 0) + 1; });
  const keys = [...SEM_CODES, '—'].filter(k => by[k]);
  return `<div class="seg">${keys.map(k => `<span style="width:${by[k] / n * 100}%;background:${(ST[k] || NONE)[3]}" title="${k}: ${by[k]}"></span>`).join('')}</div>
    <div class="legend">${keys.map(k => `<span>${dot(k)}${k === '—' ? 'без статуса' : esc(ST[k][0].toLowerCase())} ${by[k]}</span>`).join('')}</div>`;
}

function vSemafor() {
  const stores = uniq(S.data.filter(e => e.sem).map(e => e.store));
  const V = S.data.filter(e => curSem(e) === 'V').sort((a, b) => (daysSince(b.sem.date) || 0) - (daysSince(a.sem.date) || 0));
  return `<div class="split"><section class="cards2">${stores.map(st => {
    const L = S.data.filter(e => e.store === st && e.sem && active(e)), v = L.filter(e => curSem(e) === 'V').length, x = S.data.filter(e => e.store === st && curSem(e) === 'X').length;
    return `<button class="scard glass" data-store="${esc(st)}"><span class="sh"><b>${esc(st)}</b><em>${L.length ? Math.round(v / L.length * 100) : 0}<i>%</i></em></span><small>${L.length} позиций · ${v} вакансий${x ? ' · уволено ' + x : ''} · дефицит</small>${segbar(L)}</button>`;
  }).join('')}</section>
  <aside class="side"><div class="lbl">Вакансии по сроку</div>${V.map(e => `<button class="row glass" data-open="${esc(e.code)}">${dot('V')}<span class="grow"><b>${esc(e.role)}</b><small>${esc(e.store)} · ${esc(e.dept)}${e.sem.comment ? ' · ' + esc(e.sem.comment) : ''}</small></span><span class="meta ${daysSince(e.sem.date) > 60 ? 'rust' : ''}">${e.sem.date ? esc(daysSince(e.sem.date)) + ' дн' : 'нет даты'}</span></button>`).join('') || '<p class="foot">Вакансий нет.</p>'}
    <div class="lbl" style="margin-top:14px">Что значат статусы</div><div class="list glass">${SEM_CODES.map(k => `<div><span>${dot(k)}<b>${k}</b> ${esc(ST[k][0])}</span></div>`).join('')}</div></aside></div>`;
}

function vStores() {
  const stores = uniq(S.data.map(e => e.store));
  if (!S.store || !stores.includes(S.store)) S.store = stores[0];
  const L = S.data.filter(e => e.store === S.store && e.sem);
  const depts = uniq(L.map(e => e.dept || 'Без отдела'));
  const order = ['Store', 'Woman', 'Man', 'Kids', 'Shopfloor', 'Stockroom'];
  depts.sort((a, b) => ((order.indexOf(a) + 1) || 99) - ((order.indexOf(b) + 1) || 99));
  return `<div class="pills">${stores.map(st => `<button class="pillbtn ${st === S.store ? 'on' : ''}" data-store="${esc(st)}">${esc(st)}</button>`).join('')}</div>
    <div class="matrix">${depts.map(d => { const items = L.filter(e => (e.dept || 'Без отдела') === d);
      items.sort((a, b) => (curSem(a) === 'X') - (curSem(b) === 'X'));
      return `<div class="dept"><div class="lbl"><span>${esc(d)}</span><span>${items.length}</span></div><div class="list glass rows">${items.map(e => `<button data-open="${esc(e.code)}" class="${S.sel === e.code ? 'sel' : ''}"><span class="nm ${e.kind === 'vacancy' || curSem(e) === 'X' ? 'muted' : ''}">${esc(label(e))}</span><span class="pos">${esc(e.role)}${e.sem?.action || e.sem?.comment ? `<small>${esc(e.sem.action || e.sem.comment)}</small>` : ''}</span>${chip(curSem(e))}</button>`).join('')}</div></div>`; }).join('')}</div>`;
}

function vNinebox() {
  const list = filtered();
  const grid = QUADS.map((row, i) => `<div class="axis">${['высокий потенциал', 'средний', 'низкий'][i]}</div>` + row.map((q, j) => {
    const ppl = list.filter(e => e.tm?.quad === q), on = S.f.quad === q;
    return `<button class="cell ${on ? 'on' : ''}" style="background:${ZBG[ZONE[i][j]]}" data-quad="${esc(q)}"><span class="ch"><b>${esc(q)}</b><em>${ppl.length}</em></span><span class="dots">${ppl.slice(0, 30).map(e => dot(curSem(e))).join('')}</span></button>`;
  }).join('')).join('');
  return filterBar() + stats(list) + `<div class="glass nine"><div class="ninegrid">${grid}<div></div><div class="axis x">низкий результат</div><div class="axis x">средний</div><div class="axis x">высокий →</div></div>
    <div class="legend"><span><i class="sq" style="background:#b9dccb"></i>развитие</span><span><i class="sq" style="background:#ecd8a6"></i>направление</span><span><i class="sq" style="background:#ebbcab"></i>коррекция</span><span>· точки — статусы семафора</span></div></div>` + table(list.filter(e => e.tm), false);
}

function vPeople() { const list = filtered(); return filterBar() + stats(list) + table(list, true); }

function vNext() {
  const list = filtered().filter(e => cat(e).next);
  return filterBar() + `<p class="note glass">Список из блока «План преемственности» на листе 9Box. Попадание в список не означает подтверждённого назначения.</p>
    <div class="cards2">${list.map(e => `<button class="ncard glass" data-open="${esc(e.code)}"><span class="sh"><b>${esc(label(e))}</b><span class="chip">${esc(e.tm?.quad || '')}</span></span><small>${esc(e.store)} · ${esc(e.role)}</small>
      <span class="tgt">→ ${esc(e.next.target || 'целевая роль не указана')}</span><small>${esc(e.next.steps || e.next.advice || '')}</small><small class="green">${esc(e.next.ready || 'готовность не указана')}</small></button>`).join('') || '<p class="foot">Нет кандидатов по фильтрам.</p>'}</div>`;
}

function vCycle() {
  const base = filtered();
  const prio = e => { const c = cat(e); return c.gate * 12 + c.pip * 10 + c.ca * 9 + c.red * 8 + c.hipo * 4 + c.next * 2 + c.pool; };
  const ok = e => { const c = cat(e); return ({ priority: Object.values(c).some(Boolean), all: true, gate: c.gate, red: c.red, ca: c.ca, pip: c.pip, hipo: c.hipo, next: c.next, overdue: overdue(e) })[S.mode]; };
  const list = base.filter(ok).sort((a, b) => prio(b) - prio(a) || label(a).localeCompare(label(b), 'ru'));
  const modes = [['priority', 'Приоритетные'], ['all', 'Все'], ['gate', 'Gate НЕТ'], ['red', 'Красная зона'], ['ca', 'Семафор CA'], ['pip', 'PIP'], ['hipo', 'Высокий потенциал'], ['next', 'Next Me'], ['overdue', 'Просрочена сверка']];
  return filterBar() + `<div class="pills">${modes.map(([k, l]) => `<button class="pillbtn ${S.mode === k ? 'on' : ''}" data-mode="${k}">${l}</button>`).join('')}</div>
    <div class="list glass rows cyc">${list.map(e => { const p = planOf(e); return `<button data-open="${esc(e.code)}" data-ptab="plan" class="${S.sel === e.code ? 'sel' : ''}"><span class="nm">${esc(label(e))}<small>${esc(e.store)} · ${esc(e.role)}</small></span><span class="tags">${tags(e)}</span><span class="meta ${!p.status || p.status === 'Не начато' ? 'rust' : 'green'}">${esc(p.status || 'Не начато')}</span></button>`; }).join('') || '<p class="foot" style="padding:12px">Нет сотрудников по выбранным условиям.</p>'}</div>`;
}

function tags(e) {
  const c = cat(e), t = [];
  if (c.gate) t.push(['Gate НЕТ', 'r']); if (c.ca) t.push(['Семафор CA', 'r']); if (c.red) t.push(['Красная зона', 'r']); if (c.pip) t.push(['PIP', 'r']);
  if (c.hipo) t.push(['Высокий потенциал', 'g']); if (c.next) t.push(['Next Me', 'g']); if (c.pool) t.push(['Dev pool', 'g']); if (overdue(e)) t.push(['Сверка просрочена', 'y']);
  return t.map(([x, k]) => `<i class="tag ${k}">${x}</i>`).join('');
}

// --- карточка сотрудника ---
function renderPanel() {
  const e = S.data.find(x => x.code === S.sel), el = $('panel');
  if (!e) { el.hidden = true; $('scrim').hidden = true; return; }
  el.hidden = false; $('scrim').hidden = false;
  const tabs = [...(e.tm ? [['eval', 'Оценка']] : []), ['sem', 'Семафор'], ...(e.kind === 'person' ? [['plan', 'План']] : [])];
  if (!tabs.some(t => t[0] === S.ptab)) S.ptab = tabs[0][0];
  const gate = e.tm ? `<span class="chip" style="background:${e.tm.gate ? '#cfe6dc' : '#f2cfc1'};color:${e.tm.gate ? '#1f5a47' : '#8a3c22'}">${e.tm.gate ? 'Gate пройден' : 'Gate не пройден'}</span>` : '';
  let body = '';
  if (S.ptab === 'eval') {
    const t = e.tm;
    body = `<div class="facts">${[[t.quad || '—', '9-box'], [LV[t.perf] || '—', 'Результативность'], [LV[t.pot] || '—', 'Потенциал'], [t.score != null ? t.score.toFixed(2).replace('.', ',') : '—', 'Балл потенциала']].map(([v, l]) => `<div><b>${esc(v)}</b><span>${l}</span></div>`).join('')}</div>
      <div class="crit"><b>Пять критериев потенциала</b>${t.crit.map((v, i) => `<div><span>${CRIT[i]}</span><span class="bars">${[1, 2, 3].map(n => `<i class="${v >= n ? 'on' : ''}"></i>`).join('')}</span><b>${v ?? '—'}</b></div>`).join('')}</div>
      <p class="foot">Gate: целостность — <b class="${t.integ ? 'green' : 'rust'}">${t.integ ? 'да' : 'нет'}</b> · надёжность — <b class="${t.rel ? 'green' : 'rust'}">${t.rel ? 'да' : 'нет'}</b></p>
      ${e.next ? `<div class="note">${e.next.target ? `<b>Next Me: ${esc(e.next.target)}</b><br>` : ''}${esc(e.next.steps || e.next.advice || '')}${e.next.ready ? `<br><small>${esc(e.next.ready)}</small>` : ''}</div>` : ''}`;
  } else if (S.ptab === 'sem') {
    const s = e.sem || {}, h = S.hist[e.code];
    body = `<div class="facts"><div><b>${chip(s.status)}</b><span>Статус</span></div><div><b>${esc(fmt(s.date))}</b><span>Дата статуса</span></div><div><b>${esc(s.action || '—')}</b><span>Действие</span></div><div><b>${esc(s.comment || '—')}</b><span>Комментарий</span></div></div>
      ${canEdit() ? `<form class="edit" data-form="sem">
        <div class="pills small">${SEM_CODES.map(k => `<label class="pillbtn ${s.status === k ? 'on' : ''}"><input type="radio" name="status" value="${k}" ${s.status === k ? 'checked' : ''}><b>${k}</b> ${esc(ST[k][0])}</label>`).join('')}</div>
        <div class="two"><label class="field"><span>Дата статуса</span><input type="date" name="date" value="${esc(s.date || '')}"></label>
        <label class="field"><span>Приоритет</span><select name="priority">${['', 'Высокий', 'Средний', 'Низкий'].map(p => `<option ${s.priority === p ? 'selected' : ''} value="${p}">${p || '—'}</option>`).join('')}</select></label></div>
        <label class="field"><span>Действие</span><input name="action" value="${esc(s.action || '')}" placeholder="Например: разговор с директором до 01.12"></label>
        <label class="field"><span>Комментарий (без ФИО других людей)</span><input name="comment" value="${esc(s.comment || '')}"></label>
        <button class="btn" type="submit">Сохранить и записать в историю</button></form>` : ''}
      <div class="lbl">История</div><div class="timeline">${!h ? '<p class="foot">Загружаю…</p>' : h.length ? h.map(x => `<div><i style="background:${(ST[x.to] || NONE)[3]}"></i><span><b>${esc(x.from ? x.from + ' → ' : '')}${esc(x.to || '—')} ${x.to && ST[x.to] ? '· ' + esc(ST[x.to][0]) : ''}</b><small>${esc(fmt(x.date))} · ${esc(x.source === 'import' ? 'загрузка Excel' : x.byEmail || '')}${x.note ? ' · ' + esc(x.note) : ''}</small></span></div>`).join('') : '<p class="foot">Изменений пока нет.</p>'}</div>`;
    if (!h) loadHistory(e.code).then(() => S.sel === e.code && renderPanel()).catch(() => { S.hist[e.code] = []; renderPanel(); });
  } else {
    const p = planOf(e), dis = canEdit() ? '' : 'disabled';
    body = `<div class="tagsrow">${tags(e)}</div><form class="edit" data-form="plan">
      <div class="two"><label class="field"><span>Статус работы</span><select name="status" ${dis}>${PLAN_STATUS.map(x => `<option ${(p.status || 'Не начато') === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label class="field"><span>Частота оценки</span><select name="frequency" ${dis}>${['Не указана', '2 раза в год', '3 раза в год'].map(x => `<option ${(p.frequency || 'Не указана') === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      ${[['talkPlanned', 'Запланирован разговор'], ['talkDone', 'Разговор состоялся'], ['followUp', 'Следующая сверка'], ['nextReview', 'Следующая оценка']].map(([k, l]) => `<label class="field"><span class="${k === 'followUp' && overdue(e) ? 'rust' : ''}">${l}</span><input type="date" name="${k}" value="${esc(p[k] || '')}" ${dis}></label>`).join('')}</div>
      <label class="field"><span>Ответственный (роль, без ФИО)</span><input name="owner" value="${esc(p.owner || '')}" placeholder="директор магазина / Area" ${dis}></label>
      <label class="field"><span>Следующее действие</span><textarea name="nextAction" rows="2" ${dis}>${esc(p.nextAction || '')}</textarea></label>
      <div class="checks">${[['talkChecked', 'Обратная связь проведена'], ['planChecked', 'План согласован'], ['startedChecked', 'Действия начаты'], ['followChecked', 'Прогресс проверен'], ['pip', 'PIP назначен'], ['pool', 'Development pool']].map(([k, l]) => `<label><input type="checkbox" name="${k}" ${p[k] ? 'checked' : ''} ${dis}> ${l}</label>`).join('')}</div>
      ${canEdit() ? '<button class="btn" type="submit">Сохранить план</button>' : ''}</form>`;
  }
  el.innerHTML = `<div class="ph"><div><div class="pn">${esc(label(e))}</div><small>${esc(e.role)} · ${esc(e.store)}${e.dept ? ' · ' + esc(e.dept) : ''}${S.showNames && nameOf(e) ? ' · ' + esc(e.code) : ''}</small></div>${gate}<button class="x" data-act="close" aria-label="Закрыть">✕</button></div>
    <div class="pills small">${tabs.map(([k, l]) => `<button class="pillbtn ${S.ptab === k ? 'on' : ''}" data-ptab="${k}">${l}</button>`).join('')}</div>${body}`;
}

async function saveSem(form) {
  const e = S.data.find(x => x.code === S.sel); if (!e) return;
  const fd = new FormData(form), to = fd.get('status') || '';
  const sem = { status: to, date: fd.get('date') || '', action: (fd.get('action') || '').trim(), priority: fd.get('priority') || '', comment: (fd.get('comment') || '').trim() };
  const ref = fb.doc(db, 'employees', e.code);
  try {
    const batch = fb.writeBatch(db);
    batch.update(ref, { sem, updatedAt: fb.serverTimestamp() });
    batch.set(fb.doc(fb.collection(ref, 'history')), { from: e.sem?.status || '', to, date: sem.date || today(), note: [sem.action, sem.comment].filter(Boolean).join(' · '), source: 'manual', by: profile.uid, byEmail: profile.email, at: fb.serverTimestamp() });
    await batch.commit();
    e.sem = sem; delete S.hist[e.code]; toast('Сохранено и записано в историю'); render();
  } catch (err) { toast('Не удалось сохранить: ' + (err.code || err.message)); }
}

async function savePlan(form) {
  const e = S.data.find(x => x.code === S.sel); if (!e) return;
  const fd = new FormData(form), plan = {};
  for (const k of ['status', 'frequency', 'talkPlanned', 'talkDone', 'followUp', 'nextReview', 'owner', 'nextAction']) plan[k] = (fd.get(k) || '').trim();
  for (const k of ['talkChecked', 'planChecked', 'startedChecked', 'followChecked', 'pip', 'pool']) plan[k] = fd.get(k) === 'on';
  plan.updatedAt = today(); plan.updatedBy = profile.email;
  try { await fb.updateDoc(fb.doc(db, 'employees', e.code), { plan, updatedAt: fb.serverTimestamp() }); e.plan = plan; toast('План сохранён'); render(); }
  catch (err) { toast('Не удалось сохранить: ' + (err.code || err.message)); }
}

function exportCsv() {
  const list = filtered();
  const head = ['Сотрудник', 'Код', 'Регион', 'Магазин', 'Отдел', 'Должность', 'Результативность', 'Потенциал', 'Балл', '9-box', 'Gate', 'Семафор', 'Дата статуса', 'Статус плана', 'Следующая сверка', 'Следующее действие'];
  const rows = list.map(e => [label(e), e.code, e.region, e.store, e.dept, e.role, LV[e.tm?.perf] || '', LV[e.tm?.pot] || '', e.tm?.score ?? '', e.tm?.quad || '', e.tm ? (e.tm.gate ? 'Да' : 'Нет') : '', curSem(e), e.sem?.date || '', planOf(e).status || '', planOf(e).followUp || '', planOf(e).nextAction || '']);
  const csv = '﻿' + [head, ...rows].map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(';')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = 'talentbox_' + today() + '.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------------- Загрузка Excel (админ) ----------------
function vImport() {
  const I = S.imp || {};
  const r = I.ds?.report;
  return `<div class="drops">
    <label class="drop ${I.sem ? 'ok' : ''}"><input type="file" accept=".xlsx,.xlsm" data-file="sem" hidden><b>Семафор</b><small>Лист «list»: Store, отдел, Position, Name, Status, Action, Status date, Priority, Comment</small><span class="pill">${I.sem ? `✓ ${esc(I.semName)} · ${I.sem.rows.length} строк` : 'выбрать файл'}</span></label>
    <label class="drop ${I.tm ? 'ok' : ''}"><input type="file" accept=".xlsx,.xlsm" data-file="tm" hidden><b>9box · Talent Management</b><small>Лист «Оценка» + блок «План преемственности» на листе 9Box</small><span class="pill">${I.tm ? `✓ ${esc(I.tmName)} · ${I.tm.rows.length} оценок` : 'выбрать файл'}</span></label>
  </div>
  ${I.error ? `<div class="msg err" style="margin-top:12px">${esc(I.error)}</div>` : ''}
  ${r ? `<div class="card glass report"><b>Проверка перед загрузкой</b>
    <div class="facts">${[[r.semPeople, 'сотрудников в семафоре'], [r.vacancies, 'вакансий'], [r.tmRows, 'оценок 9box'], [r.matched, 'сопоставлено по ФИО'], [I.changes ?? '…', 'смен статуса к записи в историю'], [I.newCount ?? '…', 'новых записей']].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>
    ${r.semOnly.length ? `<details><summary>Есть в семафоре, нет в 9box: ${r.semOnly.length}</summary><p class="foot">${r.semOnly.map(esc).join(', ')}</p></details>` : ''}
    ${r.tmOnly.length ? `<details><summary>Есть в 9box, нет в семафоре: ${r.tmOnly.length}</summary><p class="foot">${r.tmOnly.map(esc).join(', ')}</p></details>` : ''}
    <p class="foot">В облако уйдут ФИО, статусы, оценки и Next Me. Каждый пользователь увидит только сотрудников своих магазинов.</p>
    <button class="btn" data-act="upload" ${I.busy ? 'disabled' : ''}>${I.busy ? 'Загружаю…' : 'Загрузить в облако'}</button></div>` : ''}
  ${S.data.some(e => e.name) ? `<div class="card glass report"><b>ФИО в облаке: ${S.data.filter(e => e.name).length}</b><p class="foot">Если хранение ФИО в Firebase не согласуют, удалите их отсюда. Коды, статусы, оценки и история останутся; имена сохранятся только в этом браузере.</p><button class="btn ghost" data-act="wipeNames">Удалить ФИО из облака</button></div>` : ''}
  <p class="foot" style="margin:12px 8px 0">Можно загрузить один файл или оба. Повторная загрузка обновляет данные; смены статуса семафора автоматически попадают в историю.</p>`;
}

let XLSX;
async function readFile(kind, file) {
  S.imp = S.imp || {}; S.imp.error = '';
  try {
    XLSX = XLSX || await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
    const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
    const sheets = Object.fromEntries(wb.SheetNames.map(n => [n, XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null })]));
    if (kind === 'sem') { S.imp.sem = parseSemaphore(sheets); S.imp.semName = file.name; }
    else { S.imp.tm = parseTalent(sheets); S.imp.tmName = file.name; }
    await prepareImport();
  } catch (err) { S.imp.error = err.message || String(err); }
  render();
}

async function getSalt() {
  const ref = fb.doc(db, 'meta', 'secret');
  const snap = await fb.getDoc(ref);
  if (snap.exists() && snap.data().salt) return snap.data().salt;
  const salt = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');
  await fb.setDoc(ref, { salt, createdAt: fb.serverTimestamp(), by: profile.email });
  return salt;
}
const sha = async t => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))), b => b.toString(16).padStart(2, '0')).join('');

async function prepareImport() {
  const I = S.imp;
  I.salt = I.salt || await getSalt();
  I.ds = await buildDataset(I.sem || null, I.tm || null, I.salt, sha);
  const have = new Map(S.data.map(e => [e.code, e]));
  I.changes = I.ds.records.filter(r => r.sem && have.has(r.code) && (have.get(r.code).sem?.status || '') !== r.sem.status).length;
  I.newCount = I.ds.records.filter(r => !have.has(r.code)).length;
}

async function upload() {
  const I = S.imp; if (!I?.ds) return;
  I.busy = true; render();
  try {
    const have = new Map(S.data.map(e => [e.code, e]));
    const ops = [];
    for (const r of I.ds.records) {
      const ref = fb.doc(db, 'employees', r.code);
      const data = { code: r.code, kind: r.kind, store: r.store, region: r.region, role: r.role, updatedAt: fb.serverTimestamp() };
      if (r.name) data.name = r.name;
      if (r.dept || !have.has(r.code)) data.dept = r.dept;
      if (r.sem) data.sem = r.sem;
      if (r.tm) data.tm = r.tm;
      if (r.tm) data.next = r.next || null;
      ops.push(['set', ref, data]);
      const prev = have.get(r.code);
      if (r.sem && (prev?.sem?.status || '') !== r.sem.status) {
        ops.push(['set', fb.doc(fb.collection(ref, 'history')), { from: prev?.sem?.status || '', to: r.sem.status, date: r.sem.date || I.ds.asOf || today(), note: prev ? 'обновление семафора' : 'первая загрузка', source: 'import', by: profile.uid, byEmail: profile.email, at: fb.serverTimestamp() }]);
      }
    }
    for (let i = 0; i < ops.length; i += 400) {
      const b = fb.writeBatch(db);
      ops.slice(i, i + 400).forEach(([, ref, data]) => b.set(ref, data, { merge: true }));
      await b.commit();
    }
    const rep = I.ds.report;
    await fb.addDoc(fb.collection(db, 'imports'), { at: fb.serverTimestamp(), by: profile.email, asOf: I.ds.asOf || '', semFile: !!I.sem, tmFile: !!I.tm,
      counts: { semPeople: rep.semPeople, vacancies: rep.vacancies, tmRows: rep.tmRows, matched: rep.matched, changes: I.changes, created: I.newCount } });
    const names = { ...S.names }; I.ds.records.forEach(r => { if (r.name) names[r.code] = r.name; });
    S.names = names; saveNames(names);
    await loadData();
    S.imp = null; toast('Загружено: ' + I.ds.records.length + ' записей'); go('today');
  } catch (err) { I.busy = false; I.error = 'Ошибка загрузки: ' + (err.code || err.message); render(); }
}

async function wipeNames() {
  const L = S.data.filter(e => e.name);
  if (!L.length || !confirmWipe()) return;
  const names = { ...S.names }; L.forEach(e => { names[e.code] = e.name; }); S.names = names; saveNames(names);
  try {
    for (let i = 0; i < L.length; i += 400) { const b = fb.writeBatch(db); L.slice(i, i + 400).forEach(e => b.update(fb.doc(db, 'employees', e.code), { name: fb.deleteField() })); await b.commit(); }
    L.forEach(e => delete e.name); toast('ФИО удалены из облака: ' + L.length); render();
  } catch (err) { toast('Не удалось удалить: ' + (err.code || err.message)); }
}
let wipeArmed = 0;
function confirmWipe() { if (Date.now() - wipeArmed < 5000) return true; wipeArmed = Date.now(); toast('Нажмите ещё раз в течение 5 секунд, чтобы удалить ФИО из облака'); return false; }

// ---------------- События ----------------
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-open],[data-go],[data-act],[data-quad],[data-store],[data-mode],[data-ptab]');
  if (!t || !$('app').contains(t) && !$('panel').contains(t)) return;
  if (t.dataset.act === 'close' || t.id === 'scrim') { S.sel = null; return renderPanel(); }
  if (t.dataset.open) { S.sel = t.dataset.open; if (t.dataset.ptab) S.ptab = t.dataset.ptab; else if (!S.ptab) S.ptab = 'sem'; return render(); }
  if (t.dataset.ptab && $('panel').contains(t)) { S.ptab = t.dataset.ptab; return renderPanel(); }
  if (t.dataset.go) return go(t.dataset.go);
  if (t.dataset.quad) { S.f.quad = S.f.quad === t.dataset.quad ? '' : t.dataset.quad; return render(); }
  if (t.dataset.store) { if (S.view === 'semafor') { S.store = t.dataset.store; return go('stores'); } S.store = t.dataset.store; return render(); }
  if (t.dataset.mode) { S.mode = t.dataset.mode; return render(); }
  if (t.dataset.act === 'reset') { S.f = { q: '', region: '', store: '', role: '', quad: '', sem: '' }; return render(); }
  if (t.dataset.act === 'csv') return exportCsv();
  if (t.dataset.act === 'upload') return upload();
  if (t.dataset.act === 'wipeNames') return wipeNames();
});
$('scrim').addEventListener('click', () => { S.sel = null; renderPanel(); });
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && S.sel) { S.sel = null; renderPanel(); }
  if (ev.key === 'Enter' && ev.target.matches('tr[data-open]')) { S.sel = ev.target.dataset.open; render(); }
});
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.dataset.f) { S.f[t.dataset.f] = t.value; render(); }
  if (t.dataset.act === 'names') { S.showNames = t.checked; render(); }
  if (t.dataset.file && t.files[0]) readFile(t.dataset.file, t.files[0]);
  if (t.name === 'status' && t.type === 'radio') t.closest('.pills').querySelectorAll('label').forEach(l => l.classList.toggle('on', l.contains(t)));
});
let qT;
document.addEventListener('input', ev => {
  if (ev.target.dataset.f === 'q') { clearTimeout(qT); const v = ev.target.value; qT = setTimeout(() => { S.f.q = v; render(); const i = document.querySelector('[data-f="q"]'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }, 250); }
});
document.addEventListener('submit', ev => {
  const f = ev.target.dataset.form; if (!f) return;
  ev.preventDefault(); f === 'sem' ? saveSem(ev.target) : savePlan(ev.target);
});

boot();
