# Talentbox

Единый HR-инструмент: семафор позиций + Talent Review (9-box, Next Me, план «Между циклами»).
Статический сайт на GitHub Pages, вход и общие данные через Firebase.

## Принципы данных
- Excel (семафор и 9box) загружается и разбирается **только в браузере**.
- В Firebase уходят **только коды** сотрудников, статусы, оценки и планы. ФИО остаются на устройстве.
- Excel/CSV в репозиторий класть нельзя: `.gitignore` и проверка в GitHub Actions это блокируют.

## Первый запуск
1. Firebase Console → создать проект → Firestore (регион выбирается один раз).
2. Authentication → Sign-in method → **Email/Password** → Enable.
3. Authentication → Settings → Authorized domains → добавить `sinfirislamov-bit.github.io`.
4. Project settings → Your apps → Web app → скопировать `firebaseConfig` в `js/config.js`.
5. Firestore → Rules → вставить содержимое `firestore.rules` → Publish.
6. Authentication → Users → Add user (email + временный пароль).
7. Firestore → коллекция `users` → документ с ID = UID пользователя:
   `{ role: "admin", stores: [], email: "..." }`
   Роли: `admin`, `hrbp`, `director`, `viewer`. `stores` — список магазинов, которые видит пользователь.
8. GitHub → Settings → Pages → Source: **GitHub Actions**.

## Роли
| Роль | Видит | Может |
|---|---|---|
| admin | всё | загрузка Excel, пользователи, все правки |
| hrbp | свои магазины | статусы семафора, планы |
| director | свой магазин | статусы семафора, планы |
| viewer | свои магазины | только просмотр |
