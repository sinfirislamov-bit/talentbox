import { firebaseConfig } from './config.js';

const $ = id => document.getElementById(id);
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
const configured = Object.values(firebaseConfig).every(Boolean);

let auth, db, fb = {};
let profile = null;

function show(id) { for (const s of ['login', 'noAccess', 'app']) $(s).hidden = s !== id; }
function msg(text, kind = 'err') { const m = $('loginMsg'); m.textContent = text; m.className = 'msg ' + kind; m.hidden = !text; }

async function boot() {
  if (!configured) { $('setupMsg').hidden = false; $('loginBtn').disabled = true; $('resetBtn').disabled = true; return; }
  const v = '10.12.2', base = `https://www.gstatic.com/firebasejs/${v}/`;
  const [{ initializeApp }, A, F] = await Promise.all([
    import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')
  ]);
  const app = initializeApp(firebaseConfig);
  auth = A.getAuth(app); db = F.getFirestore(app); fb = { ...A, ...F };
  await A.setPersistence(auth, A.browserSessionPersistence); // выход при закрытии браузера
  A.onAuthStateChanged(auth, onUser);
}

async function onUser(user) {
  if (!user) { profile = null; show('login'); return; }
  try {
    const snap = await fb.getDoc(fb.doc(db, 'users', user.uid));
    if (!snap.exists() || !snap.data().role) { $('noAccessEmail').textContent = user.email; $('noAccessUid').value = user.uid; show('noAccess'); return; }
    profile = { uid: user.uid, email: user.email, ...snap.data() };
    startApp();
  } catch (e) { msg('Не удалось загрузить профиль: ' + (e.code || e.message)); show('login'); }
}

$('loginForm').addEventListener('submit', async ev => {
  ev.preventDefault(); msg('');
  $('loginBtn').disabled = true;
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

// ---- Приложение после входа ----
const VIEWS = {
  today: ['Сегодня', 'сводка по вашим магазинам'],
  semafor: ['Семафор', 'статусы позиций по магазинам'],
  stores: ['Магазины', 'штатная матрица и история статусов'],
  ninebox: ['9-box', 'финальные оценки Talent Review'],
  people: ['Сотрудники', 'все оценки и статусы семафора'],
  next: ['Next Me', 'кандидаты в преемники'],
  cycle: ['Между циклами', 'план сопровождения'],
  import: ['Загрузка Excel', 'семафор и 9box · файлы читаются только в браузере']
};

function startApp() {
  const ini = (profile.email || '?').slice(0, 2).toUpperCase();
  $('avatar').textContent = ini;
  $('meLine').textContent = profile.email + ' · ' + (ROLE_RU[profile.role] || profile.role);
  document.querySelectorAll('[data-admin]').forEach(el => el.hidden = profile.role !== 'admin');
  document.querySelectorAll('#nav [data-view]').forEach(b => b.onclick = () => go(b.dataset.view));
  show('app');
  go(location.hash.slice(1) in VIEWS ? location.hash.slice(1) : 'today');
}

function go(view) {
  if (view === 'import' && profile.role !== 'admin') view = 'today';
  history.replaceState(null, '', '#' + view);
  document.querySelectorAll('#nav [data-view]').forEach(b => { if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const [t, sub] = VIEWS[view];
  const v = $('view');
  v.replaceChildren();
  const h = document.createElement('div'); h.className = 'head'; h.innerHTML = `${t}<span>${sub}</span>`; v.append(h);
  if (view === 'import') return v.append(importView());
  const c = document.createElement('div'); c.className = 'card glass'; c.style.marginTop = '20px';
  c.innerHTML = '<span class="pill">в разработке</span><p class="foot" style="margin:10px 0 0">Экран переносится с макета. Данные появятся после первой загрузки Excel.</p>';
  v.append(c);
}

function importView() {
  const w = document.createElement('div'); w.style.marginTop = '20px';
  w.innerHTML = `<div class="drops">
    <div class="drop"><b>Семафор</b><small>semaphore int.xlsx · лист «list»: магазин, отдел, должность, ФИО, статус, действие, дата статуса, приоритет, комментарий</small><span class="pill">парсер появится после получения образца файла</span></div>
    <div class="drop"><b>9box · Talent Management</b><small>финальные оценки: ФИО, должность, магазин, эффективность, Gate, 5 критериев, балл, квадрат, Succession</small><span class="pill">парсер появится после получения образца файла</span></div>
  </div>
  <p class="foot" style="margin:12px 8px 0">ФИО остаются в этом браузере. В облако уходят только коды сотрудников, статусы и оценки.</p>`;
  return w;
}

boot();
