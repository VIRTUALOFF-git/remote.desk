# remote-service: договор API (для параллельной работы)

Общий договор между сервисом (`services/remote-service`) и консолью (`apps/web`). Меняется только через основного агента.
Основа — [спецификация базы](2026-12-14-remote-service-db.md) и [план 1](../plans/2026-12-14-remote-service-1-vhod.md).

## Общее

- Все пути под `/api`. Ответ всегда `{ success, data, error }`. Коды: 400 неверные данные, 401 не вошёл, 403 нет прав, 404 не найдено, 409 конфликт, 429 слишком много попыток.
- Вход — cookie `vo_session` (HttpOnly, SameSite=Strict, Path=/api). Консоль шлёт запросы с `credentials: "include"`, тело — JSON.
- Время — строки ISO 8601 (UTC). Идентификаторы — uuid.
- Права (`src/auth/roles.ts`): `view`, `connect`, `manage-devices` — у всех; `connect-unattended` — старший и админ; `manage-engineers`, `manage-policies` — только админ.

## Устройство кода сервиса (обязательно для всех агентов)

- `src/db/schema/index.ts` реэкспортирует файлы схемы: `core.ts` (инженеры, входы, журнал), `devices.ts`, `sessions.ts`. Каждый агент правит только свой файл и одну строку в `index.ts`.
- `CoreModule` (глобальный) отдаёт `DB`, `CLOCK`, `APP_CONFIG`, `AuthService`. Каждая область — свой Nest-модуль (`EngineersModule`, `DevicesModule`, `SessionsModule`), подключается одной строкой в `AppModule`.
- События журнала — через `appendJournal`; новые значения добавляются в `JournalAction`.
- **Миграции в ветках не коммитить** (папку `drizzle/` не трогать, кроме основы). Для тестов `test/db.ts` создаёт таблицы из текущей схемы; общий набор миграций генерирует основной агент после слияния.

## Вход и инженеры

| Метод и путь | Тело | Ответ `data` | Право |
|---|---|---|---|
| `POST /auth/login` | `{ login, password }` | `Engineer` | открыт |
| `POST /auth/logout` | — | `null` | вошёл |
| `GET /auth/me` | — | `Engineer` | вошёл |
| `POST /auth/desk` | `{ ticket }` — пропуск из Service Desk | `Engineer & { next: string \| null }`; `next` — куда перейти после входа: только `/from-ticket?ticket=N` (клиент `&company=<uuid>` необязателен) или `/connect/<uuid ПК>` (номер заявки `?ticket=N` необязателен) — часть подписанного пропуска; неверный — `null`, вход на главную | открыт |
| `GET /engineers` | — | `EngineerView[]` | manage-engineers |
| `POST /engineers` | `{ login, name, role, password }` | `EngineerView` (201) | manage-engineers |
| `PATCH /engineers/:id` | `{ name?, role?, active? }` | `EngineerView` | manage-engineers |
| `POST /engineers/:id/password` | `{ password }` | `null` | manage-engineers |

`Engineer = { id, login, name, role: "engineer"|"senior"|"admin", source: "own"|"service-desk" }` (`source` — откуда учётка; время в заявку списывается только у учёток из деска); `EngineerView = Engineer & { active, createdAt }`.

## Организации, группы, устройства

| Метод и путь | Тело / параметры | Ответ `data` | Право |
|---|---|---|---|
| `GET /organizations` | — | `Organization[]` | view |
| `POST /organizations` | `{ name }` | `Organization` (201) | manage-devices |
| `PATCH /organizations/:id` | `{ name?, archived? }` — согласие и доступ к серверам меняются в правилах (`PUT /rules/…`) | `Organization` | manage-devices |
| `DELETE /organizations/:id` | — | `{ id, devices }` — сколько ПК ушло в «Неразобранные» | manage-devices; `protected` — manage-policies |
| `GET /organizations/:id/groups` | — | `Group[]` | view |
| `GET /organizations/:id/cmdb-items` | — | `{ id, name, cardNo, serialNumber, model, typeName, contactName, linkedDevice: { id, name } \| null }[]` — карточки оборудования клиента из деска (по номеру карточки, без номера — в конце); у своей организации — `[]`; 404 — нет организации | view |
| `POST /organizations/:id/groups` | `{ name }` | `Group` (201) | manage-devices |
| `PATCH /groups/:id` | `{ name }` | `Group` | manage-devices |
| `GET /devices` | `?organizationId=&unassigned=true&q=` | `Device[]` | view |
| `GET /devices/:id` | — | `Device` | view |
| `POST /devices` | `{ engineId, name, organizationId, groupId?, kind? }` | `Device` (201); 409 если `engineId` занят. Возврат удалённого ПК сохраняет `kind: server` и `consentOverride` | manage-devices; вернуть ранее защищённый ПК к другому клиенту — manage-policies |
| `PATCH /devices/:id` | `{ name?, organizationId?, groupId?, kind?, consentOverride? }` | `Device` | manage-devices; `consentOverride`, `kind` server → workstation, смена `organizationId` у `protected` — manage-policies |
| `DELETE /devices/:id` | — | `{ id }` | manage-devices; `protected` — manage-policies |
| `PUT /devices/:id/cmdb` | `{ cmdbItemId: uuid \| null }` | `Device`. Карточка уже у другого ПК — снимается с того (последнее побеждает); 404 — нет ПК или карточки; 409 — ПК не у клиента из деска («Сначала отнесите ПК к клиенту из Service Desk») или карточка другого клиента. Журнал `device.cmdb_linked` / `device.cmdb_unlinked` (`cmdbItemId`; при снятии с другого ПК — `reason: "moved_to_other_device"`, `toDeviceId`) | manage-devices |

- `Organization = { id, name, source: "own"|"service-desk", externalId: string|null, consentMode: "always"|"unattended-servers", askConsent: boolean, protected: boolean, archived, devices, online }` — `consentMode` и `askConsent` — действующие правила клиента, свои или общие (`unattended-servers` = `serversUnattended`; `askConsent` — спрашивать разрешение у пользователя ПК при прямом подключении); `externalId` — uuid клиента в Service Desk (только у `source = service-desk`, иначе `null`).
- `Group = { id, organizationId, name, devices }`
- `Device = { id, engineId, name, userName, os, agentVersion, kind: "workstation"|"server", organizationId, organizationName, groupId, groupName, source: "agent"|"manual", online, lastSeenAt, consentOverride: "inherit"|"ask"|"skip", askConsent: boolean, protected: boolean, files: "allowed"|"denied"|"update-program"|"unconfirmed", cmdb: { id, name, cardNo: number|null, serialNumber: string|null } | null }` — `organizationId: null` значит «Неразобранные»; `askConsent` — вычисленный итог согласия (`ask` → да, `skip` → нет, `inherit` → по действующим правилам клиента; без организации — по общим); `online` = `lastSeenAt` не старше 2 минут. Смена организации сбрасывает группу. `protected` — ПК клиента защищён правилами (сервер или итог `askConsent`), у организации — есть свои правила или защищённые ПК; `protected: false` у ПК без организации. Отказ — 403 с текстом; сверка с Service Desk не ограничивается. Правка и удаление ПК или клиента, столкнувшиеся с чужой (взаимная блокировка), — 409 «повторите».
- Настройки согласия (`2026-12-16-connect-consent.md`): у ПК журнал `device.consent_changed` с `{ from, to }` — только если значение действительно поменялось; правка одного согласия не пишет `device.updated`. У клиента согласие — в правилах (раздел «Правила и настройки»); записи `organization.consent_changed` остались только в старом журнале.
- Удаление мягкое (`deleted_at`): запись пропадает из всех списков и отвечает 404, но остаётся в базе — история сеансов сохраняет имена. Удалённый ПК синхронизация не возвращает; `POST /devices` с тем же `engineId` возвращает прежнюю запись (журнал `device.restored`). Удаление организации переносит её ПК в «Неразобранные» без группы и убирает её свои правила. Журнал: `device.deleted`, `organization.deleted`.
- Привязка ПК к карточке оборудования (`cmdb`) снимается сама, когда ПК перенесли к другому клиенту или в «Неразобранные», удалили ПК или его клиента: журнал `device.cmdb_unlinked` с `reason: device_moved | device_deleted` (при удалении клиента из деска — `by: "service-desk"`).
- Раз в минуту сервис читает список ПК у сервера соединения (служебный API на `127.0.0.1`, вход логином/паролем администратора сервера соединения из `.env`): новые ID → «Неразобранные», у известных обновляются `lastSeenAt`, версия, система. Сбой чтения — запись в лог, без падения.

## Сеансы, коды, журнал

| Метод и путь | Тело / параметры | Ответ `data` | Право |
|---|---|---|---|
| `POST /sessions` | `{ deviceId, ticket?, unattended?: boolean }` | `Session` (201) | connect; при `unattended` — connect-unattended, устройство `server`, по действующим правилам `serversUnattended`, иначе 403; при `serverTicketRequired` без номера заявки — 409 `code: "ticket-required"` |
| `POST /devices/:id/connect` | `{ ticket?, unattended?: boolean }` (тело можно не слать) | `{ engineId, pass: "invite:<код>", expiresAt, session: Session, consentRequired: boolean }` (201); код пропуска — только в ответе. `consentRequired: true` — у ПК итог «спрашивать»: сервис попросил пропуск с `consent: { required: true, engineer: <имя инженера> }`, на ПК появится окно «Разрешить / Отклонить». Если сервер соединения в ответ не подтвердил `consent_required` (старая версия) — 409 `engine-consent-unsupported`, пропуск инженеру не отдаётся. Прямое подключение (`2026-12-15-direct-connect.md`): пропуск у сервера соединения + сеанс в одной транзакции (свой незакрытый сеанс с этим ПК переиспользуется — `session` существующий, в журнале `reused: true`), журнал `device.direct_pass_issued` / `device.direct_pass_denied`. 403 — не привязан к организации, организация в архиве, правила «без присмотра» (сервер — всегда без присмотра); 409 — ПК не от программы (`source ≠ agent`), не в сети, сервер соединения не знает ПК; к серверу при правиле `serverTicketRequired` без номера заявки (целое 1…999 999 999) — 409 `code: "ticket-required"`, до выдачи пропуска и без траты попытки; при своём открытом сеансе с заявкой номер не нужен, а в свой открытый сеанс с сервером без заявки присланный номер дописывается (в журнале `ticketRecorded`); 429 — больше 10 выдач в минуту на инженера; 503 — выключено на сервере (нет `ENGINE_SERVICE_TOKEN`) или сервер соединения не выдал пропуск. Без пропуска сеанс не открывается | connect |
| `POST /sessions/:id/end` | `{ note? }` (`billMinutes` из тела игнорируется) | `Session`; 409 если уже закончен; закончить может тот, кто начал, или админ. Минуты считает сервер: вверх до 5, не меньше 5, не больше 240 (тогда `billCapped: true`). Учётка инженера сеанса из деска и номер заявки в `ticket` — итог `session.finished` в очередь деска (`deskState: queued`); учётка `own` — `own_account`; без номера заявки — `none` (консоль предлагает привязать). Журнал `session.ended` с `{ billMinutes, billCapped, deskState }` | connect |
| `POST /sessions/:id/ticket` | `{ ticket: число 1…999 999 999 }` или `{ create: true }` | `Session` (200). Только закрытый сеанс со `deskState` `none` или `failed`, не с 0 минут (сеанс не начался — 409), не `legacy` и не без минут (409 «Сеанс до связки с Service Desk — время списывайте в деске вручную»), своим инженером или `admin` (иначе 403); учётка инженера сеанса — из деска (иначе 409); 404 — нет сеанса. Каждая привязка — новая попытка (`attemptId`), в очередь `session.finished` или `session.create_ticket`; журнал `session.ticket_bound` | connect |
| `GET /sessions` | `?from=&to=&deviceId=&engineerId=&limit=` | `Session[]` (новые сверху, limit ≤ 200, по умолчанию 50) | view |
| `POST /quick-codes` | `{ ticket? }` | `{ id, code, ticket, expiresAt }` — код показывается один раз | connect |
| `GET /quick-codes/active` | — | `{ id, ticket, expiresAt }[]` — свои живые коды | connect |
| `POST /quick-codes/redeem` | `{ code }` | `{ sessionId, engineerName }`; 404 неверный/истёкший/использованный | открыт; не больше 10 попыток за 15 минут с адреса (429) |
| `GET /journal` | `?from=&to=&engineerId=&action=&limit=&before=` | `JournalEntry[]` (новые сверху, limit ≤ 200, `before` — id для листания) | view |

- `Session = { id, deviceId, deviceName, organizationName, engineerId, engineerName, kind: "agent"|"one-time", ticket, startedAt, endedAt, billMinutes, note, deskState: "none"|"queued"|"sent"|"failed"|"own_account"|"legacy", deskError: string|null, billCapped: boolean, outsideHours: boolean|null }` — `deskState` — итог для Service Desk (`legacy` — сеанс закончился до связки с деском, миграция 0008; не привязывается, время списывается в деске вручную), `deskError` — причина отказа деска, `billCapped` — списано 240 минут из большего («проверьте время»), `outsideHours` — сеанс начат вне рабочих часов по правилам, действовавшим при старте (потом не меняется; `null` — сеанс до миграции 0010).
- `JournalEntry = { id, at, engineerId, engineerName, action, targetType, targetId, details, ip }`
- Выданные пропуска прямого подключения — в таблице `direct_passes` (номер пропуска, сеанс, ПК, инженер, нужен ли запрос согласия, итог; кода нет). Раз в 15 секунд сервис спрашивает `GET {ENGINE_ADMIN_URL}/api/service/passes/{pass_id}` по пропускам с согласием за последние 10 минут без итога и пишет журнал `session.consent_allowed` / `session.consent_denied` / `session.consent_timeout` / `session.consent_unsupported` / `session.consent_cancelled` (`engineerId: null`, в `details` — `passId`, `deviceId`, `engineerId`, `decidedAt`, `sessionClosed`). Разбор состояния: `consent_pending` и `issued` — ждать; `consent_allowed` и `used` — «разрешено» (`session.consent_allowed`); `consent_denied` / `consent_timeout` / `consent_unsupported` / `consent_cancelled` (инженер ушёл, не дождавшись ответа) — `session.consent_denied` / `session.consent_timeout` / `session.consent_unsupported` / `session.consent_cancelled`; `expired` (пропуск не предъявили) — итог `unused`, без журнала, сеанс не трогаем; 404 — итог `unknown`, больше не спрашивать, предупреждение в лог, без журнала. При отказе (`denied` / `timeout` / `unsupported` / `cancelled`) сеанс закрывается сам с 0 минут — только если у этого сеанса нет более нового пропуска (выдан позже) и по сеансу ни разу не было итога `allowed`; иначе работа идёт или шла — только журнал с `sessionClosed: false`. Заметки при закрытии: `denied` — «Пользователь ПК отклонил подключение»; `timeout` — «Пользователь ПК не ответил»; `unsupported` — «Программа на ПК не умеет спрашивать разрешение»; `cancelled` — «Подключение отменено до ответа пользователя ПК». Сбой сети — в лог, проход прерывается до следующего. Нет `ENGINE_SERVICE_TOKEN` — проверка выключена.
- `filesAllowed: false` — запрет файлов на ПК клиента при любом входе; список уходит серверу соединения сразу после сохранения, перед выдачей пропуска и каждые 15 секунд. `files: "update-program"` — запрет есть, но программа на ПК старая. Прерывания пользователем ПК опрашиваются раз в 5 секунд: сеанс закрывается с заметкой «Прервано клиентом», журнал — `session.interrupted`. Подробно — [`2026-12-24-session-plaque.md`](2026-12-24-session-plaque.md).
- Незакрытый сеанс старше 12 часов сервис закрывает сам (проверка раз в 10 минут) с записью `session.auto_closed`: 240 минут, `billCapped: true`; в деск сам не уходит — `deskState: failed`, `deskError` «Сеанс закрыт автоматически — проверьте время» (инженер привязывает вручную).
- Код — 6 цифр, живёт 15 минут, хранится хеш; двух живых одинаковых не бывает (при совпадении — новый).

## Правила и настройки

Спецификация — `2026-12-24-client-rules.md`.

| Метод и путь | Тело | Ответ `data` | Право |
|---|---|---|---|
| `GET /rules` | — | `{ defaults: Rules, defaultsVersion: uuid, organizations: OrgRules[] }` — неудалённые и неархивные клиенты по имени | view |
| `PUT /rules/default` | `{ rules: Rules, version: uuid }` | `{ rules, version }` | manage-policies |
| `PUT /rules/organizations/:id` | `{ rules: Rules, version: uuid \| null, defaultsVersion?: uuid }` — создаёт или меняет свои | `OrgRules`; 404 — клиента нет или удалён | manage-policies |
| `DELETE /rules/organizations/:id?version=` | — вернуть общие | `OrgRules`; своих не было — 200 без изменений; 404 — клиента нет | manage-policies |
| `GET /rules/permissions` | — | `{ roles: { id, label }[], permissions: { id, label, roles: Role[] }[] }` — из `src/auth/roles.ts` | view |
| `GET /servers/status` | — | `{ engine: "ok"\|"down"\|"not-configured", devicesOnline, devicesTotal, checkedAt }`; ответ живёт 15 с, адрес и ошибка — только в логе | view |

- `Rules = { askConsent, serversUnattended, serverTicketRequired, filesAllowed: boolean, workHours: { days: (1…7)[], from: "ЧЧ:ММ", to: "ЧЧ:ММ" } | null }` — лишних и пропущенных полей быть не должно (400). `days`: 1 — понедельник, не пусто, без повторов; `from` < `to`, `to` — до `24:00`; начало включается, конец нет; время — `Europe/Moscow`. `null` — не помечать.
- `version` — та, что пришла при чтении (`null`, а в `DELETE` — без параметра: своих правил не было). `defaultsVersion` обязательна при `version: null` (иначе 400): форма построена на общих правилах, поэтому сверяются и они; при своих правилах не сверяется. Разошлась с базой — 409 `code: "rules-changed"` «Правила уже изменил другой администратор», ничего не меняется; сохранение без изменений версию не меняет.
- `OrgRules = { id, name, own: boolean, version: uuid | null, rules: Rules }` — `rules` действующие: свои у клиента, иначе общие. ПК без клиента и разовые подключения — общие.
- Журнал `rules.updated` (цель `rules`/`default` или `organization`/id) и `rules.reset`: `{ from, to }` — правила целиком, у клиента ещё `name`, у `rules.updated` клиента — `fromOwn` (были ли до этого свои). Сохранение без изменений не пишется. Свои правила удалённого клиента — в `organization.deleted`, поле `rules`.

## Связка с Service Desk: итоги сеансов

Переходник деска работает по ключу интеграции (`/integration/desk/*`). Элементы очереди (`GET /integration/desk/outbox`):

- `session.finished` — `{ sessionId, attemptId, ticketNumber, deskEngineerId, minutes, startedAt, endedAt, device, note }`;
- `session.create_ticket` — те же поля без `ticketNumber`, плюс `companyId` (uuid клиента в деске или `null`).

`attemptId` — новый uuid на каждую постановку в очередь (завершение или привязка); повторы одного элемента идут с тем же `attemptId`, ключ повтора в деске — `remote:<attemptId>`.

| Метод и путь | Тело | Ответ `data` |
|---|---|---|
| `POST /integration/desk/sessions/:id/result` | `{ attemptId, ok: true, ticketNumber }` или `{ attemptId, ok: false, error }` (`error` обрезается до 300 знаков) | `{ deskState }`. Итог устаревшей попытки — 200 без изменений. Для текущей попытки: `queued` → `sent` (номер заявки записывается в `ticket`) или `failed` (`deskError`); повтор того же итога — 200; противоположный или сеанс не ждёт итога — 409; для попытки `session.finished` номер в `ok: true` должен совпасть с привязанным, иначе 409, ждущий сеанс переводится в `failed` с `deskError` «Service Desk ответил номером другой заявки — привяжите заново» (привязать можно заново) и запись `session.desk_result` с `rejected: "ticket_mismatch"`; для `session.create_ticket` записывается номер новой заявки; нет сеанса — 404. Журнал `session.desk_result` |

### Оборудование (CMDB)

Спецификация — `2026-12-21-desk-cmdb.md`. Обмен переходника раз в минуту: карточки → привязки, сделанные в деске → список ПК.

| Метод и путь | Тело | Ответ `data` |
|---|---|---|
| `PUT /integration/desk/cmdb/snapshot` | `{ items: [{ id, companyId, name, cardNo, serialNumber?, model?, typeName?, contactName? }] }` — до 20 000, тело до 8 МБ (сервис и nginx); имя до 300 знаков; пустые необязательные поля — `null` | `{ created, updated, removed, unlinked }`. Заменяет копию: новые добавляются, изменённые обновляются, отсутствующие удаляются; привязки к исчезнувшим карточкам и к карточкам, перешедшим к другому клиенту, снимаются (`reason: card_removed \| card_other_client`, `by: "service-desk"`). Пустой список при непустой копии — 400; связка выключена — 409 |
| `GET /integration/desk/devices` | — | `[{ id, name, companyId, online, lastSeenAt, os, cmdbItemId }]` — живые ПК клиентов из деска |
| `POST /integration/desk/devices/:id/cmdb` | `{ cmdbItemId: uuid \| null, requestId: uuid, by: uuid сотрудника деска }` | `{ ok: true }`. Те же проверки и правило «последнее побеждает»; повтор с тем же `requestId` после успеха — 200 без изменений, тот же `requestId` с другим ПК или карточкой — 409 «requestId уже использован для другого запроса»; гонка с другой привязкой той же карточки (одновременная или встречная) — 503 «…повторите» (переходник повторяет запрос; 404/409 — закрывает); 404 / 409 с текстом (отказ не запоминается). Журнал с `by: "service-desk"`, `deskEngineerId`, `requestId` |

## Консоль

- `httpApi.ts` реализует `RemoteApi` через эти пути и к тестовой реализации не обращается; чего в API нет (стена экранов) — в консоли раздел «скоро».
- На 409 `ticket-required` консоль показывает окно «Номер заявки» и повторяет подключение с номером; если пароль уже введён — без окна открывает обычный сеанс (`POST /sessions` без `unattended`).
- Выбор реализации: `VITE_API=mock` — тестовые данные (тесты, разработка); иначе настоящий API.
- 401 на любом запросе → экран входа `/login`.
