# Связка с деском, часть 2: заявка — план работ на стороне Service Desk

> **Для агентов-исполнителей:** обязательный навык — superpowers:subagent-driven-development (рекомендуется) или superpowers:executing-plans. Шаги — чек-боксы `- [ ]`.

**Цель:** из заявки деска одним нажатием открывается Remote со страницей «Подключение по заявке», а итог сеанса из очереди Remote превращается в деске в списание времени и видимый клиенту комментарий (или в новую заявку) — от имени инженера и без повторов.

**Устройство:** ticket-service и worklog-service принимают ключ повтора `remote:<attemptId>` — uuid попытки из элемента очереди Remote; повтор возвращает уже созданное, новая попытка (перепривязка) идёт с новым ключом. engineer-service кладёт в пропуск поле `next`, проверив заявку запросом в ticket-service с cookie сотрудника. Веб получает кнопку «Подключиться» в шапке заявки. Переходник `remote-bridge` разбирает очередь Remote: от имени сотрудника (`sd_session` с его `sub`) ищет или создаёт заявку, списывает время, пишет комментарий, сообщает итог в Remote и только потом подтверждает элемент.

**Стек:** pnpm-монорепо, NestJS 10, Drizzle (миграции SQL пишутся вручную + запись в `drizzle/meta/_journal.json`), Jest (`ts-jest`) в сервисах, Vitest + Testing Library в `apps/web`.

**Документ с решениями:** [`../specs/2026-12-21-desk-tickets.md`](../specs/2026-12-21-desk-tickets.md) — разделы «Пропуск входа» и «Деск». Контракт с Remote — формат элементов очереди `session.finished` / `session.create_ticket` и `POST /api/integration/desk/sessions/:id/result`.

**Правила:** TDD — сначала тест, убедиться, что он падает, потом код. Коммиты — только по слову владельца: шаги «Коммит» выполнять, когда владелец разрешил коммитить эту работу; иначе копить изменения в ветке. Ветка в репозитории деска — `feat/remote-tickets` (создана от `e03170fa`). Название ядра нигде не писать. Никаких адресов, ключей и имён клиентов в репозитории — только заглушки (`example.test`).

**Команды** (все — из корня репозитория деска `service.desk-remote-bridge`):
- Один тест сервиса: `cd services/<сервис> && pnpm exec jest <путь от каталога сервиса>`; все тесты: `pnpm --filter @service-desk/<пакет> test`; типы: `pnpm --filter @service-desk/<пакет> typecheck`.
- Пакеты: `@service-desk/ticket-service`, `@service-desk/worklog-service`, `@service-desk/engineer-service`, `@service-desk/remote-bridge`.
- Веб: `cd apps/web && pnpm exec vitest run <путь>`; все: `pnpm --dir apps/web test`; типы: `pnpm --dir apps/web typecheck`.

## Файлы

**ticket-service (`services/ticket`):**
- Создать `src/tickets/idempotency-key.ts` — форматы ключей повтора и их каналы.
- Изменить `src/tickets/dto/create-ticket.dto.ts`, `src/tickets/dto/add-comment.dto.ts`, `src/tickets/tickets.service.ts` (создание ~98, комментарий ~544, помощник уникальности ~55), `src/tickets/tickets.repository.ts` (`AddCommentParams` ~173, `addComment` ~1079, новый `findCommentByIdempotencyKey`), `src/db/schema/comments.ts`.
- Создать `drizzle/0032_comment_idempotency_key.sql`, дописать `drizzle/meta/_journal.json`.
- Тесты: новые `src/tickets/dto/create-ticket.dto.spec.ts`, `src/tickets/idempotency-key.spec.ts`; дописать `src/tickets/dto/add-comment.dto.spec.ts`, `src/tickets/tickets.service.spec.ts`.

**worklog-service (`services/worklog`):**
- Создать `src/common/unique-violation.ts`.
- Изменить `src/time-entries/dto/log-time.dto.ts`, `src/db/schema/time-entries.ts`, `src/time-entries/time-entries.repository.ts`, `src/time-entries/time-entries.service.ts`, `src/time-entries/time-entries.controller.ts`.
- Создать `drizzle/0007_time_entry_idempotency_key.sql`, дописать `drizzle/meta/_journal.json`.
- Тесты: новые `src/time-entries/dto/log-time.dto.spec.ts`, `src/common/unique-violation.spec.ts`; дописать `src/time-entries/time-entries.service.spec.ts`, `src/time-entries/time-entries.controller.spec.ts`.

**engineer-service (`services/engineer`):**
- Изменить `src/remote/remote-ticket.ts` (поле `next`, `fromTicketPath`), `src/remote/remote-login.service.ts`, `src/remote/remote-login.controller.ts`, `src/remote/remote-login.module.ts`, `src/config.ts` (`TICKET_SERVICE_URL`).
- Создать `src/remote/ticket-lookup.ts` (заявка по номеру в ticket-service от имени сотрудника), `src/remote/dto/remote-ticket.dto.ts`.
- Тесты: дописать `src/remote/remote-ticket.spec.ts`, `src/remote/remote-login.service.spec.ts`, `src/remote/remote-login.controller.spec.ts`; новый `src/remote/ticket-lookup.spec.ts`.

**Веб (`apps/web/src`):**
- Изменить `lib/api/remote.ts` (`requestRemoteTicket` с номером заявки), `pages/TicketPage.tsx` (шапка, ~1141).
- Создать `components/RemoteConnectButton.tsx`.
- Тесты: новые `lib/api/remote.test.ts`, `components/RemoteConnectButton.test.tsx`.

**remote-bridge (`services/remote-bridge/src`):**
- Изменить `config.ts` (`TICKET_SERVICE_URL`, `WORKLOG_SERVICE_URL`), `remote-client.ts` (`sessionResult`), `bridge.service.ts` (разбор очереди вместо «подтвердить всё»), `app.module.ts`.
- Создать `desk-api.ts` (запросы в деск от имени сотрудника), `session-items.ts` (разбор элементов, тексты, классификация ошибок), `session-outbox.ts` (обработка одного элемента).
- Тесты: дописать `config.spec.ts`, `remote-client.spec.ts`, `bridge.service.spec.ts`; новые `desk-api.spec.ts`, `session-items.spec.ts`, `session-outbox.spec.ts`.
- Изменить `services/remote-bridge/.env.example`, `services/remote-bridge/README.md`, `infra/docker-compose.prod.yml` (переходнику и engineer-service — адреса сервисов).

**Журнал:** `ЖУРНАЛ.md` — запись к выкладке.

**Адреса сервисов** (из `infra/docker-compose.prod.yml`): ticket-service — `http://ticket-service:3001`, worklog-service — `http://worklog-service:3005`, engineer-service — `http://engineer-service:3002`. Переходник и engineer-service получают их переменными `TICKET_SERVICE_URL` / `WORKLOG_SERVICE_URL` с этими значениями по умолчанию — так же, как сейчас `ENGINEER_SERVICE_URL`.

---

## ticket-service

### Задача 1: ключ `remote:<uuid>` при создании заявки

**Файлы:** создать `services/ticket/src/tickets/idempotency-key.ts`; изменить `src/tickets/dto/create-ticket.dto.ts`, `src/tickets/tickets.service.ts`; тесты — новые `src/tickets/idempotency-key.spec.ts`, `src/tickets/dto/create-ticket.dto.spec.ts`, дописать `src/tickets/tickets.service.spec.ts`.

Ключ привязан к каналу: `telegram:…` — только `channel: 'telegram'` (как сейчас), `remote:…` — только `channel: 'api'`. Уникальный индекс `(tenant_id, channel, idempotency_key)` уже есть (миграция 0031) — новой миграции не нужно.

- [ ] **Шаг 1. Тест** `services/ticket/src/tickets/idempotency-key.spec.ts`:

```ts
import { idempotencyKeyFitsChannel, REMOTE_IDEMPOTENCY_KEY, TICKET_IDEMPOTENCY_KEY } from './idempotency-key.js';

const SESSION = '0f8fad5b-d9cb-469f-a165-70867728950e';

describe('ключи повтора заявки', () => {
  it('принимает telegram:<чат>:<сообщение> и remote:<uuid>', () => {
    expect(TICKET_IDEMPOTENCY_KEY.test('telegram:-100500:7')).toBe(true);
    expect(TICKET_IDEMPOTENCY_KEY.test(`remote:${SESSION}`)).toBe(true);
    expect(TICKET_IDEMPOTENCY_KEY.test(`remote:${SESSION.toUpperCase()}`)).toBe(true);
  });
  it('отвергает мусор и remote без uuid', () => {
    for (const bad of ['remote:', 'remote:123', `remote:${SESSION}x`, 'telegram:abc:1', 'other:1']) {
      expect(TICKET_IDEMPOTENCY_KEY.test(bad)).toBe(false);
    }
    expect(REMOTE_IDEMPOTENCY_KEY.test('telegram:-100500:7')).toBe(false);
  });
  it('telegram — только канал telegram, remote — только api', () => {
    expect(idempotencyKeyFitsChannel('telegram:-100500:7', 'telegram')).toBe(true);
    expect(idempotencyKeyFitsChannel('telegram:-100500:7', 'api')).toBe(false);
    expect(idempotencyKeyFitsChannel(`remote:${SESSION}`, 'api')).toBe(true);
    expect(idempotencyKeyFitsChannel(`remote:${SESSION}`, 'telegram')).toBe(false);
    expect(idempotencyKeyFitsChannel(`remote:${SESSION}`, 'manual')).toBe(false);
  });
});
```

`services/ticket/src/tickets/dto/create-ticket.dto.spec.ts`:

```ts
import { createTicketSchema } from './create-ticket.dto.js';

const BASE = { title: 'Удалённое подключение к ПК БУХ-03', requesterId: '00000000-0000-0000-0000-000000000005' };

describe('createTicketSchema.idempotencyKey', () => {
  it('принимает ключ Remote', () => {
    const key = 'remote:0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(createTicketSchema.parse({ ...BASE, channel: 'api', idempotencyKey: key }).idempotencyKey).toBe(key);
  });
  it('по-прежнему принимает ключ Telegram', () => {
    expect(createTicketSchema.parse({ ...BASE, idempotencyKey: 'telegram:-100500:7' }).idempotencyKey).toBe('telegram:-100500:7');
  });
  it('отвергает произвольную строку', () => {
    expect(() => createTicketSchema.parse({ ...BASE, idempotencyKey: 'remote:not-a-uuid' })).toThrow();
  });
});
```

В `src/tickets/tickets.service.spec.ts`, в `describe('createTicket')`, рядом с тестами Telegram:

```ts
    it('returns the existing Remote ticket for a repeated api call', async () => {
      const key = 'remote:0f8fad5b-d9cb-469f-a165-70867728950e';
      const ticket = makeTicket({ channel: 'api', idempotencyKey: key });
      const repo = makeMockRepo({
        findByIdempotencyKey: jest.fn().mockResolvedValue(ticket),
        create: jest.fn(),
      });
      const service = new TicketsService(repo, makeMockRouting(), makeMockEngineer(), makeMockGuard(), makeMockExecutor());

      const result = await service.createTicket(TENANT_ID, {
        title: 'Удалённое подключение', requesterId: REQUESTER_ID, assigneeId: ACTOR_ID, channel: 'api',
        idempotencyKey: key, customFields: {},
      }, ACTOR_ID);

      expect(result).toEqual(expect.objectContaining({ id: ticket.id, idempotentReplay: true }));
      expect(repo.findByIdempotencyKey).toHaveBeenCalledWith(TENANT_ID, 'api', key);
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('rejects a Remote key on the telegram channel', async () => {
      const repo = makeMockRepo({ create: jest.fn() });
      const service = new TicketsService(repo, makeMockRouting(), makeMockEngineer(), makeMockGuard(), makeMockExecutor());
      await expect(service.createTicket(TENANT_ID, {
        title: 'X', requesterId: REQUESTER_ID, channel: 'telegram',
        idempotencyKey: 'remote:0f8fad5b-d9cb-469f-a165-70867728950e', customFields: {},
      }, ACTOR_ID)).rejects.toThrow(BadRequestException);
      expect(repo.create).not.toHaveBeenCalled();
    });
```

- [ ] **Шаг 2.** `cd services/ticket && pnpm exec jest src/tickets/idempotency-key.spec.ts src/tickets/dto/create-ticket.dto.spec.ts src/tickets/tickets.service.spec.ts` — падают: нет модуля `idempotency-key`, схема не принимает `remote:`, сервис отвергает ключ на канале `api`.

- [ ] **Шаг 3. Код.** `services/ticket/src/tickets/idempotency-key.ts`:

```ts
/**
 * Ключи повтора. Отправитель передаёт один и тот же ключ при каждом повторе —
 * деск отдаёт уже созданное, а не плодит дубли.
 * - `telegram:<чат>:<сообщение>` — бот, только для заявок канала telegram;
 * - `remote:<uuid попытки>` — переходник VIRTUALOFF Remote, канал api.
 */
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const REMOTE_IDEMPOTENCY_KEY = new RegExp(`^remote:${UUID}$`, 'i');
export const TICKET_IDEMPOTENCY_KEY = new RegExp(`^(telegram:-?\\d+:\\d+|remote:${UUID})$`, 'i');

const CHANNEL_BY_PREFIX: Readonly<Record<string, string>> = { telegram: 'telegram', remote: 'api' };

export function idempotencyKeyFitsChannel(key: string, channel: string): boolean {
  const prefix = key.slice(0, key.indexOf(':')).toLowerCase();
  return CHANNEL_BY_PREFIX[prefix] === channel;
}
```

В `src/tickets/dto/create-ticket.dto.ts` заменить строку с `idempotencyKey`:

```ts
  /** Ключ повтора: telegram:<чат>:<сообщение> (бот) или remote:<uuid попытки> (Remote). */
  idempotencyKey: z.string().max(128).regex(TICKET_IDEMPOTENCY_KEY).optional(),
```

и добавить импорт `import { TICKET_IDEMPOTENCY_KEY } from '../idempotency-key.js';`.

В `src/tickets/tickets.service.ts` (`createTicket`, ~98) заменить проверку канала:

```ts
    if (dto.idempotencyKey && !idempotencyKeyFitsChannel(dto.idempotencyKey, channel)) {
      throw new BadRequestException('idempotencyKey: telegram:… — только для channel=telegram, remote:… — только для channel=api');
    }
```

и добавить импорт `import { idempotencyKeyFitsChannel } from './idempotency-key.js';`.

- [ ] **Шаг 4.** Тот же запуск — всё проходит (старый тест «rejects a Telegram source key on another channel» тоже).
- [ ] **Шаг 5. Коммит:** `git add services/ticket/src/tickets/idempotency-key.ts services/ticket/src/tickets/idempotency-key.spec.ts services/ticket/src/tickets/dto/create-ticket.dto.ts services/ticket/src/tickets/dto/create-ticket.dto.spec.ts services/ticket/src/tickets/tickets.service.ts services/ticket/src/tickets/tickets.service.spec.ts && git commit -m "feat(ticket): ключ повтора remote:<uuid> при создании заявки"`.

### Задача 2: ключ повтора у комментария

**Файлы:** изменить `services/ticket/src/db/schema/comments.ts`, `src/tickets/dto/add-comment.dto.ts`, `src/tickets/tickets.repository.ts`, `src/tickets/tickets.service.ts`; создать `drizzle/0032_comment_idempotency_key.sql`, дописать `drizzle/meta/_journal.json`; тесты — `src/tickets/dto/add-comment.dto.spec.ts`, `src/tickets/tickets.service.spec.ts`.

Повтор с тем же ключом возвращает уже созданный комментарий (без уведомлений и автоматизаций). Ключ, занятый комментарием другой заявки или другого автора, — 409.

- [ ] **Шаг 1. Тест.** Дописать в `src/tickets/dto/add-comment.dto.spec.ts`:

```ts
  it('принимает необязательный ключ Remote и отвергает другие форматы', () => {
    const key = 'remote:0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(addCommentSchema.parse({ body: 'hi', idempotencyKey: key }).idempotencyKey).toBe(key);
    expect(addCommentSchema.parse({ body: 'hi' }).idempotencyKey).toBeUndefined();
    expect(() => addCommentSchema.parse({ body: 'hi', idempotencyKey: 'telegram:-1:2' })).toThrow();
  });
```

В `src/tickets/tickets.service.spec.ts`: в `makeComment` добавить поле `idempotencyKey: null,`; в `makeMockRepo` — `findCommentByIdempotencyKey: jest.fn().mockResolvedValue(null),`; в `describe('addComment')`:

```ts
    const KEY = 'remote:0f8fad5b-d9cb-469f-a165-70867728950e';

    it('повтор с тем же ключом возвращает уже созданный комментарий', async () => {
      const existing = makeComment({ idempotencyKey: KEY });
      const repo = makeMockRepo({
        findCommentByIdempotencyKey: jest.fn().mockResolvedValue(existing),
        addComment: jest.fn(),
      });
      const automation = makeMockExecutor();
      const service = new TicketsService(repo, makeMockRouting(), makeMockEngineer(), makeMockGuard(), automation);

      const result = await service.addComment(TENANT_ID, TICKET_ID,
        { body: 'A comment', isInternal: false, mentionIds: [], idempotencyKey: KEY }, ACTOR_ID);

      expect(result).toBe(existing);
      expect(repo.findCommentByIdempotencyKey).toHaveBeenCalledWith(TENANT_ID, KEY);
      expect(repo.addComment).not.toHaveBeenCalled();
      expect(automation.run).not.toHaveBeenCalled();
    });

    it('новый ключ — комментарий создаётся с ключом', async () => {
      const comment = makeComment({ idempotencyKey: KEY });
      const repo = makeMockRepo({
        findById: jest.fn().mockResolvedValue(makeTicket()),
        addComment: jest.fn().mockResolvedValue(comment),
      });
      const service = new TicketsService(repo, makeMockRouting(), makeMockEngineer(), makeMockGuard(), makeMockExecutor());

      await service.addComment(TENANT_ID, TICKET_ID,
        { body: 'A comment', isInternal: false, mentionIds: [], idempotencyKey: KEY }, ACTOR_ID);

      expect(repo.addComment).toHaveBeenCalledWith(TENANT_ID, expect.objectContaining({ idempotencyKey: KEY }));
    });

    it('гонка за ключ — возвращает комментарий победителя', async () => {
      const winner = makeComment({ idempotencyKey: KEY });
      const repo = makeMockRepo({
        findById: jest.fn().mockResolvedValue(makeTicket()),
        findCommentByIdempotencyKey: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(winner),
        addComment: jest.fn().mockRejectedValue({ cause: { code: '23505', constraint: 'ticket_comments_tenant_idempotency_key_uq' } }),
      });
      const service = new TicketsService(repo, makeMockRouting(), makeMockEngineer(), makeMockGuard(), makeMockExecutor());

      await expect(service.addComment(TENANT_ID, TICKET_ID,
        { body: 'A comment', isInternal: false, mentionIds: [], idempotencyKey: KEY }, ACTOR_ID)).resolves.toBe(winner);
    });

    it('ключ занят комментарием другой заявки или другого автора — 409', async () => {
      for (const other of [
        makeComment({ idempotencyKey: KEY, ticketId: '00000000-0000-0000-0000-0000000000aa' }),
        makeComment({ idempotencyKey: KEY, authorId: '00000000-0000-0000-0000-0000000000bb' }),
      ]) {
        const repo = makeMockRepo({ findCommentByIdempotencyKey: jest.fn().mockResolvedValue(other) });
        const service = new TicketsService(repo, makeMockRouting(), makeMockEngineer(), makeMockGuard(), makeMockExecutor());
        await expect(service.addComment(TENANT_ID, TICKET_ID,
          { body: 'x', isInternal: false, mentionIds: [], idempotencyKey: KEY }, ACTOR_ID)).rejects.toThrow(ConflictException);
      }
    });
```

- [ ] **Шаг 2.** `cd services/ticket && pnpm exec jest src/tickets/dto/add-comment.dto.spec.ts src/tickets/tickets.service.spec.ts` — падают: нет поля в схеме и логики повтора (и ошибка типов `idempotencyKey` в `CommentSelect`).

- [ ] **Шаг 3. Код.**

`src/db/schema/comments.ts` — импорт `uniqueIndex`, поле и индекс:

```ts
import { boolean, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
// …в колонках, после deletedAt:
    /** Ключ повтора (remote:<uuid попытки>): повтор возвращает этот же комментарий. */
    idempotencyKey: text('idempotency_key'),
// …в индексах:
  (t) => [
    index('ticket_comments_tenant_ticket_idx').on(t.tenantId, t.ticketId),
    uniqueIndex('ticket_comments_tenant_idempotency_key_uq').on(t.tenantId, t.idempotencyKey),
  ],
```

`drizzle/0032_comment_idempotency_key.sql`:

```sql
-- Ключ повтора комментария (remote:<uuid попытки>): повтор возвращает уже созданный комментарий.
-- NULL у обычных комментариев уникальность не нарушает.
ALTER TABLE "ticket_comments" ADD COLUMN "idempotency_key" text;
CREATE UNIQUE INDEX "ticket_comments_tenant_idempotency_key_uq" ON "ticket_comments" ("tenant_id", "idempotency_key");
```

В `drizzle/meta/_journal.json` после записи `0031_ticket_idempotency_key`:

```json
    {
      "idx": 32,
      "version": "7",
      "when": 1787000040000,
      "tag": "0032_comment_idempotency_key",
      "breakpoints": true
    }
```

`src/tickets/dto/add-comment.dto.ts` — поле (импорт `REMOTE_IDEMPOTENCY_KEY` из `../idempotency-key.js`):

```ts
  /** Ключ повтора от переходника Remote: повтор возвращает уже созданный комментарий. */
  idempotencyKey: z.string().max(128).regex(REMOTE_IDEMPOTENCY_KEY).optional(),
```

`src/tickets/tickets.repository.ts`: в `AddCommentParams` — `idempotencyKey?: string;`; в `addComment` в объект `insert` — `idempotencyKey: params.idempotencyKey ?? null,`; новый метод рядом с `findCommentById`:

```ts
  async findCommentByIdempotencyKey(tenantId: string, key: string): Promise<CommentSelect | null> {
    return withTenant(this.handle.db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(ticketComments)
        .where(and(eq(ticketComments.tenantId, tenantId), eq(ticketComments.idempotencyKey, key)))
        .limit(1);
      return row ?? null;
    });
  }
```

`src/tickets/tickets.service.ts`: обобщить помощник (~55) и использовать его в `createTicketRow`:

```ts
const IDEMPOTENCY_CONSTRAINT = 'tickets_tenant_channel_idempotency_key_uq';
const COMMENT_IDEMPOTENCY_CONSTRAINT = 'ticket_comments_tenant_idempotency_key_uq';

function isUniqueViolation(error: unknown, constraint: string): boolean {
  let current = error;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
    const value = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (value.code === '23505' && value.constraint === constraint) return true;
    current = value.cause;
  }
  return false;
}
```

(в `createTicketRow`: `if (!params.idempotencyKey || !isUniqueViolation(error, IDEMPOTENCY_CONSTRAINT)) throw error;`).

`addComment` (~544) целиком:

```ts
  async addComment(
    tenantId: string,
    ticketId: string,
    dto: AddCommentDto,
    actorId?: string,
    sessionToken?: string,
  ): Promise<CommentSelect> {
    if (!actorId) {
      throw new BadRequestException('x-actor-id is required to author a comment');
    }
    if (dto.idempotencyKey) {
      const existing = await this.findCommentReplay(tenantId, ticketId, actorId, dto.idempotencyKey);
      if (existing) return existing;
    }

    const ticket = await this.getTicket(tenantId, ticketId);

    let comment: CommentSelect;
    try {
      comment = await this.repo.addComment(tenantId, {
        ticketId,
        authorId: actorId,
        body: dto.body,
        isInternal: dto.isInternal,
        mentionIds: dto.mentionIds,
        idempotencyKey: dto.idempotencyKey,
      });
    } catch (error) {
      if (!dto.idempotencyKey || !isUniqueViolation(error, COMMENT_IDEMPOTENCY_CONSTRAINT)) throw error;
      // Параллельный повтор успел первым — его транзакция уже зафиксирована.
      const winner = await this.findCommentReplay(tenantId, ticketId, actorId, dto.idempotencyKey);
      if (!winner) throw error;
      return winner;
    }

    await this.automation.run(tenantId, ticket, { event: 'commented' }, sessionToken).catch(() => undefined);
    return comment;
  }

  /** Комментарий, уже созданный с этим ключом; чужой (другая заявка или автор) — 409. */
  private async findCommentReplay(
    tenantId: string,
    ticketId: string,
    actorId: string,
    key: string,
  ): Promise<CommentSelect | null> {
    const existing = await this.repo.findCommentByIdempotencyKey(tenantId, key);
    if (!existing) return null;
    if (existing.ticketId !== ticketId || existing.authorId !== actorId) {
      throw new ConflictException('Комментарий с этим ключом уже добавлен в другую заявку');
    }
    return existing;
  }
```

- [ ] **Шаг 4.** Тот же запуск — проходит. Затем `pnpm --filter @service-desk/ticket-service typecheck` — если другие `*.spec.ts` собирают `CommentSelect` руками, добавить им `idempotencyKey: null`.
- [ ] **Шаг 5. Коммит:** `git add services/ticket/src services/ticket/drizzle && git commit -m "feat(ticket): ключ повтора у комментария заявки"`.

---

## worklog-service

### Задача 3: ключ повтора у списания времени

**Файлы:** создать `services/worklog/src/common/unique-violation.ts`; изменить `src/time-entries/dto/log-time.dto.ts`, `src/db/schema/time-entries.ts`, `src/time-entries/time-entries.repository.ts`, `src/time-entries/time-entries.service.ts`, `src/time-entries/time-entries.controller.ts`; создать `drizzle/0007_time_entry_idempotency_key.sql`, дописать `drizzle/meta/_journal.json`; тесты — новые `src/common/unique-violation.spec.ts`, `src/time-entries/dto/log-time.dto.spec.ts`, дописать `src/time-entries/time-entries.service.spec.ts`, `src/time-entries/time-entries.controller.spec.ts`.

Повтор проверяется в контроллере **до** проверки закрытого периода и блокировки проекта: иначе повтор через двое суток (деск был выключен) получил бы 403 за уже существующую запись. Запись под тем же ключом, но другого сотрудника или другой заявки — 409.

- [ ] **Шаг 1. Тесты.**

`src/common/unique-violation.spec.ts`:

```ts
import { isUniqueViolation } from './unique-violation.js';

describe('isUniqueViolation', () => {
  it('находит 23505 нужного индекса и во вложенной причине', () => {
    expect(isUniqueViolation({ code: '23505', constraint: 'a' }, 'a')).toBe(true);
    expect(isUniqueViolation({ cause: { cause: { code: '23505', constraint: 'a' } } }, 'a')).toBe(true);
  });
  it('другой индекс или код — нет', () => {
    expect(isUniqueViolation({ code: '23505', constraint: 'b' }, 'a')).toBe(false);
    expect(isUniqueViolation({ code: '23503', constraint: 'a' }, 'a')).toBe(false);
    expect(isUniqueViolation(new Error('x'), 'a')).toBe(false);
  });
});
```

`src/time-entries/dto/log-time.dto.spec.ts`:

```ts
import { logTimeSchema } from './log-time.dto.js';

const BASE = { ticketId: '33333333-3333-3333-3333-333333333333', durationMinutes: 30 };

describe('logTimeSchema.idempotencyKey', () => {
  it('необязательный ключ remote:<uuid>', () => {
    const key = 'remote:0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(logTimeSchema.parse({ ...BASE, idempotencyKey: key }).idempotencyKey).toBe(key);
    expect(logTimeSchema.parse(BASE).idempotencyKey).toBeUndefined();
  });
  it('другие форматы отвергаются', () => {
    expect(() => logTimeSchema.parse({ ...BASE, idempotencyKey: 'remote:1' })).toThrow();
    expect(() => logTimeSchema.parse({ ...BASE, idempotencyKey: 'telegram:-1:2' })).toThrow();
  });
});
```

Дописать в `src/time-entries/time-entries.service.spec.ts` (в `makeRepo` добавить `findByIdempotencyKey: jest.fn().mockResolvedValue(null),`):

```ts
describe('TimeEntriesService — ключ повтора', () => {
  const KEY = 'remote:0f8fad5b-d9cb-469f-a165-70867728950e';

  it('logManual передаёт ключ в репозиторий', async () => {
    const repo = makeRepo();
    const svc = new TimeEntriesService(repo);
    await svc.logManual(TENANT, { ticketId: TICKET, durationMinutes: 30, idempotencyKey: KEY }, ENG);
    expect((repo as never as { logManual: jest.Mock }).logManual).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: KEY }),
    );
  });

  it('findReplay: своя запись по той же заявке — возвращается', async () => {
    const entry = { id: 'e9', ticketId: TICKET, engineerId: ENG };
    const svc = new TimeEntriesService(makeRepo({ findByIdempotencyKey: jest.fn().mockResolvedValue(entry) }));
    await expect(svc.findReplay(TENANT, KEY, ENG, TICKET)).resolves.toBe(entry);
  });

  it('findReplay: ключ занят другой заявкой или сотрудником — 409', async () => {
    for (const entry of [
      { id: 'e9', ticketId: 'other', engineerId: ENG },
      { id: 'e9', ticketId: TICKET, engineerId: 'other' },
    ]) {
      const svc = new TimeEntriesService(makeRepo({ findByIdempotencyKey: jest.fn().mockResolvedValue(entry) }));
      await expect(svc.findReplay(TENANT, KEY, ENG, TICKET)).rejects.toBeInstanceOf(ConflictException);
    }
  });

  it('гонка за ключ — возвращает запись победителя', async () => {
    const winner = { id: 'e9', ticketId: TICKET, engineerId: ENG };
    const repo = makeRepo({
      logManual: jest.fn().mockRejectedValue({ cause: { code: '23505', constraint: 'time_entries_tenant_idempotency_key_uq' } }),
      findByIdempotencyKey: jest.fn().mockResolvedValue(winner),
    });
    const svc = new TimeEntriesService(repo);
    await expect(svc.logManual(TENANT, { ticketId: TICKET, durationMinutes: 30, idempotencyKey: KEY }, ENG)).resolves.toBe(winner);
  });

  it('чужая ошибка уникальности не скрывается', async () => {
    const error = { cause: { code: '23505', constraint: 'time_entries_one_running_per_engineer' } };
    const svc = new TimeEntriesService(makeRepo({ logManual: jest.fn().mockRejectedValue(error) }));
    await expect(svc.logManual(TENANT, { ticketId: TICKET, durationMinutes: 30, idempotencyKey: KEY }, ENG)).rejects.toBe(error);
  });
});
```

(в импорт из `@nestjs/common` добавить `ConflictException`).

Дописать в `src/time-entries/time-entries.controller.spec.ts`:

```ts
describe('TimeEntriesController — повтор списания из Remote', () => {
  const KEY = 'remote:0f8fad5b-d9cb-469f-a165-70867728950e';
  const dto = { ticketId: 'ticket-1', durationMinutes: 30, idempotencyKey: KEY };

  function makeLog(replay: unknown) {
    const service = {
      findReplay: jest.fn().mockResolvedValue(replay),
      logManual: jest.fn().mockResolvedValue({ id: 'new' }),
    };
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ linked: false, locked: false }) }) as never;
    const controller = new TimeEntriesController(service as never, { ensureProjectType: jest.fn() } as never);
    return { controller, service };
  }

  it('повтор отдаёт существующую запись без проверок периода и проекта', async () => {
    const { controller, service } = makeLog({ id: 'old' });
    await expect(controller.log(ctx, req, { ...dto, workedAt: new Date('2020-01-01T00:00:00Z') })).resolves.toEqual({ id: 'old' });
    expect(service.findReplay).toHaveBeenCalledWith('T', KEY, 'ME', 'ticket-1');
    expect(service.logManual).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('новый ключ — обычное списание с ключом', async () => {
    const { controller, service } = makeLog(null);
    await expect(controller.log(ctx, req, dto)).resolves.toEqual({ id: 'new' });
    expect(service.logManual).toHaveBeenCalledWith('T', expect.objectContaining({ idempotencyKey: KEY }), 'ME');
  });
});
```

- [ ] **Шаг 2.** `cd services/worklog && pnpm exec jest src/common/unique-violation.spec.ts src/time-entries` — падают: нет модуля, поля, `findReplay`.

- [ ] **Шаг 3. Код.**

`src/common/unique-violation.ts`:

```ts
/** Нарушение уникального индекса `constraint` (Postgres 23505), в том числе во вложенной причине drizzle. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  let current = error;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
    const value = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (value.code === '23505' && value.constraint === constraint) return true;
    current = value.cause;
  }
  return false;
}
```

`src/time-entries/dto/log-time.dto.ts` — поле:

```ts
  /** Ключ повтора от переходника Remote (remote:<uuid попытки>): повтор возвращает уже созданную запись. */
  idempotencyKey: z
    .string()
    .regex(/^remote:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    .optional(),
```

`src/db/schema/time-entries.ts` — колонка после `isBillable` и индекс:

```ts
    /** Ключ повтора (remote:<uuid попытки>); NULL у обычных записей. */
    idempotencyKey: text('idempotency_key'),
// …в индексах:
    uniqueIndex('time_entries_tenant_idempotency_key_uq').on(t.tenantId, t.idempotencyKey),
```

`drizzle/0007_time_entry_idempotency_key.sql`:

```sql
-- Ключ повтора списания (remote:<uuid попытки>): повтор возвращает уже созданную запись.
ALTER TABLE "time_entries" ADD COLUMN "idempotency_key" text;
CREATE UNIQUE INDEX "time_entries_tenant_idempotency_key_uq" ON "time_entries" ("tenant_id", "idempotency_key");
```

`drizzle/meta/_journal.json` — после `0006_reminders_sent`:

```json
    {
      "idx": 7,
      "version": "7",
      "when": 1786960000000,
      "tag": "0007_time_entry_idempotency_key",
      "breakpoints": true
    }
```

`src/time-entries/time-entries.repository.ts`: в `LogManualParams` — `idempotencyKey?: string;`; в `logManual` в `.values({...})` — `idempotencyKey: p.idempotencyKey ?? null,`; новый метод:

```ts
  async findByIdempotencyKey(tenantId: string, key: string): Promise<EntrySelect | null> {
    return withTenant(this.handle.db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(timeEntries)
        .where(and(eq(timeEntries.tenantId, tenantId), eq(timeEntries.idempotencyKey, key)))
        .limit(1);
      return row ?? null;
    });
  }
```

`src/time-entries/time-entries.service.ts` (импорты: `ConflictException` из `@nestjs/common`, `isUniqueViolation` из `../common/unique-violation.js`):

```ts
const IDEMPOTENCY_CONSTRAINT = 'time_entries_tenant_idempotency_key_uq';

  /** Запись, уже созданная с этим ключом; ключ другой заявки или сотрудника — 409. */
  async findReplay(tenantId: string, key: string, engineerId: string, ticketId: string): Promise<EntrySelect | null> {
    const existing = await this.repo.findByIdempotencyKey(tenantId, key);
    if (!existing) return null;
    if (existing.engineerId !== engineerId || existing.ticketId !== ticketId) {
      throw new ConflictException('Время с этим ключом уже списано по другой заявке');
    }
    return existing;
  }

  async logManual(tenantId: string, dto: LogTimeDto, engineerId: string): Promise<EntrySelect> {
    if (!engineerId) throw new BadRequestException('x-actor-id is required to log time');
    try {
      return await this.repo.logManual({
        tenantId,
        ticketId: dto.ticketId,
        engineerId,
        durationMinutes: dto.durationMinutes,
        typeId: dto.typeId,
        description: dto.description,
        workedAt: dto.workedAt,
        isBillable: dto.isBillable,
        idempotencyKey: dto.idempotencyKey,
      });
    } catch (error) {
      if (!dto.idempotencyKey || !isUniqueViolation(error, IDEMPOTENCY_CONSTRAINT)) throw error;
      const winner = await this.findReplay(tenantId, dto.idempotencyKey, engineerId, dto.ticketId);
      if (!winner) throw error;
      return winner;
    }
  }
```

`src/time-entries/time-entries.controller.ts`, метод `log` — первой строкой:

```ts
    if (dto.idempotencyKey) {
      // Повтор не проверяем на закрытый период: запись уже есть, отдаём её.
      const replay = await this.service.findReplay(ctx.tenantId, dto.idempotencyKey, ctx.actorId ?? '', dto.ticketId);
      if (replay) return replay;
    }
```

- [ ] **Шаг 4.** `cd services/worklog && pnpm exec jest` — всё проходит; `pnpm --filter @service-desk/worklog-service typecheck` — без ошибок.
- [ ] **Шаг 5. Коммит:** `git add services/worklog/src services/worklog/drizzle && git commit -m "feat(worklog): ключ повтора у списания времени"`.

---

## engineer-service

### Задача 4: поле `next` в пропуске

**Файлы:** изменить `services/engineer/src/remote/remote-ticket.ts`; тест — `src/remote/remote-ticket.spec.ts`.

- [ ] **Шаг 1. Тест.** Дописать в `src/remote/remote-ticket.spec.ts` (импорт `fromTicketPath`):

```ts
describe('поле next', () => {
  const subject = {
    sub: '11111111-1111-4111-8111-111111111111',
    tid: '22222222-2222-4222-8222-222222222222',
    email: 'ivanov@example.test',
    name: 'Иванов Иван',
    role: 'engineer' as const,
  };
  const COMPANY = '0f8fad5b-d9cb-469f-a165-70867728950e';

  it('входит в подписанную часть, v остаётся 1', () => {
    const next = fromTicketPath(1024, COMPANY);
    const ticket = buildRemoteTicket({ ...subject, next }, parseRemoteLoginKey(privateKeyBase64), 1_766_300_000, 'j');
    const [body, sig] = ticket.split('.') as [string, string];
    expect(decode(body)).toMatchObject({ v: 1, next: `/from-ticket?ticket=1024&company=${COMPANY}` });
    expect(verify(null, Buffer.from(body, 'ascii'), publicKey, Buffer.from(sig, 'base64url'))).toBe(true);
  });

  it('без next — поля в пропуске нет', () => {
    const ticket = buildRemoteTicket(subject, parseRemoteLoginKey(privateKeyBase64), 1, 'j');
    expect(decode(ticket.split('.')[0] as string)).not.toHaveProperty('next');
  });

  it('fromTicketPath: номер обязателен, клиент — только uuid и только если есть', () => {
    expect(() => fromTicketPath(0, COMPANY)).toThrow();
    expect(() => fromTicketPath(1.5, COMPANY)).toThrow();
    expect(() => fromTicketPath(1, 'x&y=1')).toThrow();
    expect(fromTicketPath(7, COMPANY.toUpperCase())).toBe(`/from-ticket?ticket=7&company=${COMPANY}`);
    expect(fromTicketPath(7, null)).toBe('/from-ticket?ticket=7');
  });
});
```

- [ ] **Шаг 2.** `cd services/engineer && pnpm exec jest src/remote/remote-ticket.spec.ts` — падает: нет `fromTicketPath` и `next`.
- [ ] **Шаг 3. Код.** В `remote-ticket.ts`:

```ts
export interface RemoteTicketSubject {
  // …прежние поля…
  /** Куда перейти в Remote после входа — только /from-ticket?…, см. fromTicketPath. */
  next?: string;
}
```

В `buildRemoteTicket` объект `claims` дополнить строкой после `role: subject.role,`:

```ts
    ...(subject.next === undefined ? {} : { next: subject.next }),
```

Новая функция:

```ts
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Страница «Подключение по заявке» в Remote: `/from-ticket?ticket=<n>`, плюс `&company=<uuid>`,
 * если у заявки есть клиент. Бросает на неверном номере или id клиента.
 */
export function fromTicketPath(ticketNumber: number, companyId: string | null): string {
  if (!Number.isSafeInteger(ticketNumber) || ticketNumber <= 0) throw new Error('Неверный номер заявки');
  if (companyId === null) return `/from-ticket?ticket=${ticketNumber}`;
  if (!UUID.test(companyId)) throw new Error('Неверный id клиента');
  return `/from-ticket?ticket=${ticketNumber}&company=${companyId.toLowerCase()}`;
}
```

(`RemoteTicketClaims extends RemoteTicketSubject` — поле `next?` наследуется.)

- [ ] **Шаг 4.** Тот же запуск — проходит.
- [ ] **Шаг 5. Коммит:** `git add services/engineer/src/remote/remote-ticket.ts services/engineer/src/remote/remote-ticket.spec.ts && git commit -m "feat(engineer): поле next в пропуске входа в Remote"`.

### Задача 5: заявка по номеру из ticket-service

**Файлы:** создать `services/engineer/src/remote/ticket-lookup.ts`; изменить `src/config.ts`; тест — новый `src/remote/ticket-lookup.spec.ts`.

engineer-service сам в другие сервисы пока не ходит — берём минимальный способ: `fetch` с cookie текущего сотрудника (`sd_session`), как `worklog-service` ходит в projects-service. ticket-service проверит сессию и активность учётки сам; RLS ограничит арендатором.

- [ ] **Шаг 1. Тест** `src/remote/ticket-lookup.spec.ts`:

```ts
import { ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { TicketLookup } from './ticket-lookup.js';

const COMPANY = '0f8fad5b-d9cb-469f-a165-70867728950e';
const reply = (status: number, body: unknown) =>
  jest.fn(async () => new Response(JSON.stringify(body), { status }));

describe('TicketLookup', () => {
  it('идёт в ticket-service с cookie сотрудника и возвращает номер и клиента', async () => {
    const fetchFn = reply(200, { id: 'x', number: 1024, clientCompanyId: COMPANY, title: 'T' });
    const lookup = new TicketLookup('http://ticket-service:3001', fetchFn as unknown as typeof fetch);
    await expect(lookup.byNumber(1024, 'tok')).resolves.toEqual({ number: 1024, clientCompanyId: COMPANY });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://ticket-service:3001/tickets/by-number/1024');
    expect((init.headers as Record<string, string>).cookie).toBe('sd_session=tok');
    expect(init.redirect).toBe('error');
  });

  it('заявка без клиента — clientCompanyId null', async () => {
    const lookup = new TicketLookup('http://t', reply(200, { number: 5, clientCompanyId: null }) as unknown as typeof fetch);
    await expect(lookup.byNumber(5, 'tok')).resolves.toEqual({ number: 5, clientCompanyId: null });
  });

  it('404 — NotFound, 401/403 — Forbidden, прочее и сеть — 503', async () => {
    const make = (f: unknown) => new TicketLookup('http://t', f as typeof fetch);
    await expect(make(reply(404, {})).byNumber(1, 't')).rejects.toBeInstanceOf(NotFoundException);
    await expect(make(reply(403, {})).byNumber(1, 't')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(make(reply(401, {})).byNumber(1, 't')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(make(reply(500, {})).byNumber(1, 't')).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(make(jest.fn().mockRejectedValue(new Error('сеть'))).byNumber(1, 't')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('чужой номер или испорченный ответ — 503', async () => {
    const make = (body: unknown) => new TicketLookup('http://t', reply(200, body) as unknown as typeof fetch);
    await expect(make({ number: 2, clientCompanyId: null }).byNumber(1, 't')).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(make({ number: 1, clientCompanyId: 'x' }).byNumber(1, 't')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
```

- [ ] **Шаг 2.** `cd services/engineer && pnpm exec jest src/remote/ticket-lookup.spec.ts` — падает: нет модуля.
- [ ] **Шаг 3. Код.** `src/remote/ticket-lookup.ts`:

```ts
import { ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';

const TIMEOUT_MS = 5000;
const UNAVAILABLE = 'Не удалось проверить заявку, попробуйте ещё раз';

const ticketSchema = z.object({
  number: z.number().int().positive(),
  clientCompanyId: z.string().uuid().nullable(),
});

export type TicketRef = z.infer<typeof ticketSchema>;

/**
 * Заявка по номеру — от имени текущего сотрудника (его cookie `sd_session`):
 * ticket-service сам проверит вход, активность учётки и арендатора.
 */
export class TicketLookup {
  constructor(
    private readonly ticketServiceUrl: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async byNumber(ticketNumber: number, sessionToken: string): Promise<TicketRef> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.ticketServiceUrl}/tickets/by-number/${ticketNumber}`, {
        headers: { cookie: `sd_session=${sessionToken}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        // cookie сотрудника не должен уйти по перенаправлению.
        redirect: 'error',
      });
    } catch {
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    if (res.status === 404) throw new NotFoundException(`Заявка №${ticketNumber} не найдена`);
    if (res.status === 401 || res.status === 403) throw new ForbiddenException('Нет доступа к заявке');
    if (!res.ok) throw new ServiceUnavailableException(UNAVAILABLE);
    const parsed = ticketSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success || parsed.data.number !== ticketNumber) throw new ServiceUnavailableException(UNAVAILABLE);
    return { number: parsed.data.number, clientCompanyId: parsed.data.clientCompanyId };
  }
}
```

В `src/config.ts` после `REMOTE_BRIDGE_ACTOR_ID`:

```ts
  /** ticket-service: проверка заявки для пропуска «Подключиться» из заявки. */
  TICKET_SERVICE_URL: z
    .string()
    .url()
    .default('http://ticket-service:3001')
    .transform((v) => v.replace(/\/+$/, '')),
```

- [ ] **Шаг 4.** Тот же запуск — проходит.
- [ ] **Шаг 5. Коммит:** `git add services/engineer/src/remote/ticket-lookup.ts services/engineer/src/remote/ticket-lookup.spec.ts services/engineer/src/config.ts && git commit -m "feat(engineer): проверка заявки в ticket-service для пропуска в Remote"`.

### Задача 6: `POST /auth/remote-ticket` принимает `{ ticketNumber? }`

**Файлы:** создать `services/engineer/src/remote/dto/remote-ticket.dto.ts`; изменить `src/remote/remote-login.service.ts`, `src/remote/remote-login.controller.ts`, `src/remote/remote-login.module.ts`, `infra/docker-compose.prod.yml`; тесты — `src/remote/remote-login.service.spec.ts`, `src/remote/remote-login.controller.spec.ts`.

Порядок проверок прежний (настройки → право `remote.*` → учётка и почта), заявка — последней: без права на Remote перебирать номера заявок через этот адрес нельзя.

- [ ] **Шаг 1. Тесты.** В `remote-login.service.spec.ts`: в `setup` добавить заглушку и передать её четвёртым аргументом:

```ts
  const tickets = { byNumber: jest.fn(async () => ({ number: 1024, clientCompanyId: COMPANY as string | null })) };
  const service = new RemoteLoginService(
    repo as unknown as RemoteLoginRepository,
    roles as unknown as RolesService,
    config as unknown as ConfigService<AppConfig, true>,
    tickets as unknown as TicketLookup,
  );
  return { service, repo, roles, tickets };
```

(константа `const COMPANY = '0f8fad5b-d9cb-469f-a165-70867728950e';`, импорт `type TicketLookup` и `NotFoundException`). Новые тесты:

```ts
describe('RemoteLoginService.issueTicket — из заявки', () => {
  const claimsOf = (url: string) =>
    JSON.parse(Buffer.from(ticketFrom(url).split('.')[0] as string, 'base64url').toString('utf8'));

  it('номер заявки — next на страницу заявки, заявка ищется от имени сотрудника', async () => {
    const { service, tickets } = setup();
    const { url } = await service.issueTicket({ tenantId: TENANT, actorId: ME }, { ticketNumber: 1024 }, 'tok');
    expect(tickets.byNumber).toHaveBeenCalledWith(1024, 'tok');
    expect(claimsOf(url).next).toBe(`/from-ticket?ticket=1024&company=${COMPANY}`);
  });

  it('без номера — как раньше, без next и без запроса заявки', async () => {
    const { service, tickets } = setup();
    const { url } = await service.issueTicket({ tenantId: TENANT, actorId: ME }, {}, 'tok');
    expect(claimsOf(url)).not.toHaveProperty('next');
    expect(tickets.byNumber).not.toHaveBeenCalled();
  });

  it('заявки нет — 404', async () => {
    const { service, tickets } = setup();
    tickets.byNumber.mockRejectedValueOnce(new NotFoundException('нет'));
    await expect(service.issueTicket({ tenantId: TENANT, actorId: ME }, { ticketNumber: 9 }, 'tok'))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('без права на Remote заявка не проверяется', async () => {
    const { service, tickets } = setup(fullEnv, ['tickets.view']);
    await expect(service.issueTicket({ tenantId: TENANT, actorId: ME }, { ticketNumber: 9 }, 'tok'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(tickets.byNumber).not.toHaveBeenCalled();
  });

  it('заявка без клиента — next только с номером', async () => {
    const { service, tickets } = setup();
    tickets.byNumber.mockResolvedValueOnce({ number: 5, clientCompanyId: null });
    const { url } = await service.issueTicket({ tenantId: TENANT, actorId: ME }, { ticketNumber: 5 }, 'tok');
    expect(claimsOf(url).next).toBe('/from-ticket?ticket=5');
  });
});
```

В `remote-login.controller.spec.ts` второй тест заменить:

```ts
  it('передаёт контекст, тело и cookie сессии в сервис', async () => {
    const service = {
      issueTicket: jest.fn(async () => ({ url: 'https://remote.example.test/login/desk#ticket=x' })),
      roster: jest.fn(async () => []),
    };
    const controller = new RemoteLoginController(service as unknown as RemoteLoginService);
    const ctx = { tenantId: 't', actorId: 'a' };
    const req = { headers: { cookie: 'x=1; sd_session=tok' } } as never;
    await expect(controller.issueTicket(ctx, { ticketNumber: 7 }, req)).resolves.toEqual({
      url: 'https://remote.example.test/login/desk#ticket=x',
    });
    expect(service.issueTicket).toHaveBeenCalledWith(ctx, { ticketNumber: 7 }, 'tok');
    await expect(controller.roster(ctx)).resolves.toEqual([]);
  });

  it('тело: номер — положительное целое, пустое тело допустимо', () => {
    expect(remoteTicketRequestSchema.parse(undefined)).toEqual({});
    expect(remoteTicketRequestSchema.parse({})).toEqual({});
    expect(remoteTicketRequestSchema.parse({ ticketNumber: 1024 })).toEqual({ ticketNumber: 1024 });
    for (const bad of [{ ticketNumber: 0 }, { ticketNumber: 1.5 }, { ticketNumber: '1' }, { other: 1 }]) {
      expect(() => remoteTicketRequestSchema.parse(bad)).toThrow();
    }
  });
```

(импорт `remoteTicketRequestSchema` из `./dto/remote-ticket.dto.js`).

- [ ] **Шаг 2.** `cd services/engineer && pnpm exec jest src/remote` — падают.
- [ ] **Шаг 3. Код.** `src/remote/dto/remote-ticket.dto.ts`:

```ts
import { z } from 'zod';

/** Тело `POST /auth/remote-ticket`. Без тела — обычный вход из меню. */
export const remoteTicketRequestSchema = z.preprocess(
  (v) => v ?? {},
  z.object({ ticketNumber: z.number().int().positive().max(2_147_483_647).optional() }).strict(),
);

export type RemoteTicketRequest = z.infer<typeof remoteTicketRequestSchema>;
```

`remote-login.service.ts`: конструктор получает четвёртый аргумент `private readonly tickets: TicketLookup`; `issueTicket`:

```ts
  /** Пропуск на минуту для текущего сотрудника; с номером заявки — с переходом на её страницу в Remote. */
  async issueTicket(
    ctx: TenantContext,
    request: RemoteTicketRequest = {},
    sessionToken: string | null = null,
  ): Promise<{ url: string }> {
    if (!this.signing) throw new ServiceUnavailableException(NOT_CONFIGURED);
    if (!ctx.actorId) throw new UnauthorizedException('Требуется вход');
    const role = remoteRole(await this.roles.getEffectivePermissions(ctx.tenantId, ctx.actorId));
    if (!role) throw new ForbiddenException('Нет доступа к удалённому доступу');
    const identity = await this.repo.findIdentity(ctx.tenantId, ctx.actorId);
    if (!identity?.isActive) throw new ForbiddenException('Учётная запись отключена');
    if (!identity.email) {
      throw new ForbiddenException('В карточке сотрудника не указана почта — она нужна для входа');
    }
    const next = await this.nextFor(request.ticketNumber, sessionToken);
    const ticket = buildRemoteTicket(
      { sub: identity.id, tid: ctx.tenantId, email: identity.email, name: identity.name, role, ...(next ? { next } : {}) },
      this.signing.key,
      Math.floor(Date.now() / 1000),
      randomUUID(),
    );
    return { url: `${this.signing.publicUrl}/login/desk#ticket=${ticket}` };
  }

  /** Страница заявки в Remote (с клиентом, если он есть). Заявки нет — 404. */
  private async nextFor(ticketNumber: number | undefined, sessionToken: string | null): Promise<string | undefined> {
    if (ticketNumber === undefined) return undefined;
    if (!sessionToken) throw new UnauthorizedException('Требуется вход');
    const ticket = await this.tickets.byNumber(ticketNumber, sessionToken);
    return fromTicketPath(ticket.number, ticket.clientCompanyId);
  }
```

(импорты: `fromTicketPath` из `./remote-ticket.js`, `TicketLookup` из `./ticket-lookup.js`, `type RemoteTicketRequest` из `./dto/remote-ticket.dto.js`).

`remote-login.controller.ts`:

```ts
  @Post('remote-ticket')
  @HttpCode(200)
  @ApiOperation({ summary: 'Пропуск входа в Remote для текущего сотрудника (живёт минуту); с ticketNumber — на страницу заявки' })
  issueTicket(
    @TenantCtx() ctx: TenantContext,
    @Body(new ZodValidationPipe(remoteTicketRequestSchema)) body: RemoteTicketRequest,
    @Req() req: Request,
  ) {
    return this.service.issueTicket(ctx, body, readSessionCookie(req));
  }
```

(импорты: `Body`, `Req` из `@nestjs/common`; `type { Request }` из `express`; `ZodValidationPipe` из `../common/zod-validation.pipe.js`; `readSessionCookie` из `../auth/session.js`; схема и тип из `./dto/remote-ticket.dto.js`).

`remote-login.module.ts` — провайдер:

```ts
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config.js';
import { TicketLookup } from './ticket-lookup.js';
// …
  providers: [
    RemoteLoginService,
    RemoteLoginRepository,
    {
      provide: TicketLookup,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) =>
        new TicketLookup(config.get('TICKET_SERVICE_URL', { infer: true })),
    },
  ],
```

(если `ConfigModule` в `app.module.ts` не глобальный — добавить его в `imports` модуля, как в соседних модулях).

`infra/docker-compose.prod.yml`, сервис `engineer-service`, `environment:` — добавить `TICKET_SERVICE_URL: http://ticket-service:3001` (значение по умолчанию то же; строка — для наглядности).

- [ ] **Шаг 4.** `cd services/engineer && pnpm exec jest src/remote` — проходит; `pnpm --filter @service-desk/engineer-service typecheck` — без ошибок.
- [ ] **Шаг 5. Коммит:** `git add services/engineer/src/remote infra/docker-compose.prod.yml && git commit -m "feat(engineer): пропуск в Remote с переходом на страницу заявки"`.

---

## Веб

### Задача 7: кнопка «Подключиться» в шапке заявки

**Файлы:** изменить `apps/web/src/lib/api/remote.ts`, `apps/web/src/pages/TicketPage.tsx` (~1141); создать `apps/web/src/components/RemoteConnectButton.tsx`; тесты — новые `apps/web/src/lib/api/remote.test.ts`, `apps/web/src/components/RemoteConnectButton.test.tsx`.

Логика — как у пункта меню (`openRemoteInNewTab`): вкладка открывается синхронно по клику, затем запрос пропуска с номером заявки, переход; ошибка — вкладку закрыть и уведомление. Видимость — `canUseRemote(can)` (любое право `remote.*`). Цвета — существующие классы кнопки «Статья в БЗ» (зелёный акцент).

- [ ] **Шаг 1. Тесты.** `apps/web/src/lib/api/remote.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { send } from './http.js';
import { requestRemoteTicket } from './remote.js';

vi.mock('./http.js', () => ({ send: vi.fn().mockResolvedValue({ url: 'https://remote.example.test/x' }) }));

describe('requestRemoteTicket', () => {
  beforeEach(() => vi.mocked(send).mockClear());

  it('из меню — без тела', async () => {
    await requestRemoteTicket();
    expect(send).toHaveBeenCalledWith('POST', '/auth/remote-ticket', undefined, undefined);
  });

  it('из заявки — с номером заявки', async () => {
    await requestRemoteTicket(undefined, 1024);
    expect(send).toHaveBeenCalledWith('POST', '/auth/remote-ticket', { ticketNumber: 1024 }, undefined);
  });
});
```

`apps/web/src/components/RemoteConnectButton.test.tsx`:

```tsx
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/apiError.js';

const mocks = vi.hoisted(() => ({ requestRemoteTicket: vi.fn(), toast: vi.fn() }));
vi.mock('../lib/api.js', () => ({ requestRemoteTicket: mocks.requestRemoteTicket }));
vi.mock('../lib/toast.js', () => ({ toast: mocks.toast }));

import { RemoteConnectButton } from './RemoteConnectButton.js';

function fakeTab() {
  return { opener: {} as unknown, location: { href: '' }, close: vi.fn() };
}

describe('RemoteConnectButton', () => {
  let tab: ReturnType<typeof fakeTab>;
  beforeEach(() => {
    tab = fakeTab();
    vi.spyOn(window, 'open').mockImplementation(() => tab as never);
    mocks.requestRemoteTicket.mockReset();
    mocks.toast.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('без прав remote.* — кнопки нет', () => {
    render(<RemoteConnectButton ticketNumber={1024} can={() => false} />);
    expect(screen.queryByRole('button', { name: /Подключиться/ })).toBeNull();
  });

  it('с любым правом remote.* — открывает вкладку и ведёт её по пропуску с номером заявки', async () => {
    mocks.requestRemoteTicket.mockResolvedValue({ url: 'https://remote.example.test/login/desk#ticket=x' });
    render(<RemoteConnectButton ticketNumber={1024} can={(k) => k === 'remote.connect'} />);
    fireEvent.click(screen.getByRole('button', { name: /Подключиться/ }));
    expect(window.open).toHaveBeenCalledWith('', '_blank');
    await waitFor(() => expect(tab.location.href).toBe('https://remote.example.test/login/desk#ticket=x'));
    expect(mocks.requestRemoteTicket).toHaveBeenCalledWith(undefined, 1024);
    expect(tab.opener).toBeNull();
  });

  it('ошибка — вкладка закрывается, уведомление', async () => {
    mocks.requestRemoteTicket.mockRejectedValue(new ApiError('HTTP 403', 403, {}));
    render(<RemoteConnectButton ticketNumber={1024} can={(k) => k === 'remote.admin'} />);
    fireEvent.click(screen.getByRole('button', { name: /Подключиться/ }));
    await waitFor(() => expect(tab.close).toHaveBeenCalled());
    expect(mocks.toast).toHaveBeenCalledWith('Нет доступа к удалённому доступу. Обратитесь к администратору', 'error');
  });
});
```

- [ ] **Шаг 2.** `cd apps/web && pnpm exec vitest run src/lib/api/remote.test.ts src/components/RemoteConnectButton.test.tsx` — падают.
- [ ] **Шаг 3. Код.** `apps/web/src/lib/api/remote.ts`:

```ts
/**
 * Пропуск входа в VIRTUALOFF Remote для текущего сотрудника (живёт минуту).
 * С номером заявки Remote после входа откроет страницу «Подключение по заявке».
 */
export function requestRemoteTicket(signal?: AbortSignal, ticketNumber?: number): Promise<RemoteTicket> {
  return send<RemoteTicket>(
    'POST',
    '/auth/remote-ticket',
    ticketNumber === undefined ? undefined : { ticketNumber },
    signal,
  );
}
```

`apps/web/src/components/RemoteConnectButton.tsx`:

```tsx
import { MonitorSmartphone } from 'lucide-react';
import type { ReactElement } from 'react';
import { requestRemoteTicket } from '../lib/api.js';
import { canUseRemote, openRemoteInNewTab } from '../lib/remoteLogin.js';
import { toast } from '../lib/toast.js';

interface Props {
  ticketNumber: number;
  can: (key: string) => boolean;
}

/** «Подключиться» в шапке заявки: Remote в новой вкладке, сразу на странице этой заявки. */
export function RemoteConnectButton({ ticketNumber, can }: Props): ReactElement | null {
  if (!canUseRemote(can)) return null;
  const connect = (): void => {
    void openRemoteInNewTab({
      open: (url, target) => window.open(url, target),
      request: () => requestRemoteTicket(undefined, ticketNumber),
      notify: (message) => toast(message, 'error'),
    });
  };
  return (
    <button
      type="button"
      onClick={connect}
      title="Подключиться к компьютеру клиента через VIRTUALOFF Remote"
      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-brand/30 px-3 text-sm font-medium text-brand hover:bg-brand/10"
    >
      <MonitorSmartphone size={14} aria-hidden focusable={false} />
      Подключиться
    </button>
  );
}
```

`apps/web/src/pages/TicketPage.tsx`: импорт `import { RemoteConnectButton } from '../components/RemoteConnectButton.js';` и в панели действий (~1141) сразу после `<PrioritySelect … />`:

```tsx
            <RemoteConnectButton ticketNumber={ticket.number} can={can} />
```

- [ ] **Шаг 4.** Тот же запуск — проходит; `pnpm --dir apps/web test` и `pnpm --dir apps/web typecheck` — зелёные (старые вызовы `requestRemoteTicket()` и `requestRemoteTicket(signal)` не меняются).
- [ ] **Шаг 5. Проверка глазами.** Открыть заявку под администратором: кнопка рядом с приоритетом, в цветах деска; под ролью без `remote.*` — кнопки нет.
- [ ] **Шаг 6. Коммит:** `git add apps/web/src/lib/api/remote.ts apps/web/src/lib/api/remote.test.ts apps/web/src/components/RemoteConnectButton.tsx apps/web/src/components/RemoteConnectButton.test.tsx apps/web/src/pages/TicketPage.tsx && git commit -m "feat(web): кнопка «Подключиться» в заявке"`.

---

## remote-bridge

Общая схема обработки элемента очереди (Задачи 9–13):

```
pullOutbox → для каждого элемента по порядку:
  неизвестный вид                → подтвердить (как раньше), в журнал
  испорченный элемент            → итог ok:false (если читаются sessionId и attemptId), подтвердить
  список сотрудников не загружен → стоп, повтор на следующем обмене
  сотрудника нет в списке Remote → итог ok:false «нет права на удалённый доступ»
  действия в деске от имени сотрудника:
     удачно                      → итог ok:true, ticketNumber
     400/401/403/404/409/422     → итог ok:false с понятным текстом
     сеть, тайм-аут, 5xx, 408/429→ стоп, элемент не подтверждается
  итог в Remote:
     принят                      → подтвердить
     200 (в т. ч. повтор и устаревшая попытка) → подтвердить
     4xx (не 408/429; 409 — противоположный итог той же попытки) → подтвердить, в журнал
     сеть/5xx                    → стоп, повтор (действия в деске повторятся без дублей — ключи)
ack(подтверждённые)
```

### Задача 8: адреса ticket-service и worklog-service

**Файлы:** изменить `services/remote-bridge/src/config.ts`, `src/bridge.service.spec.ts` (объект `config`), `.env.example`, `infra/docker-compose.prod.yml`; тест — `src/config.spec.ts`.

- [ ] **Шаг 1. Тест.** Дописать в `src/config.spec.ts`:

```ts
  it('адреса ticket-service и worklog-service — по умолчанию из compose, настраиваются', () => {
    const c = loadBridgeConfig(OK);
    expect(c.ticketServiceUrl).toBe('http://ticket-service:3001');
    expect(c.worklogServiceUrl).toBe('http://worklog-service:3005');
    const d = loadBridgeConfig({ ...OK, TICKET_SERVICE_URL: 'http://localhost:3001/', WORKLOG_SERVICE_URL: 'http://localhost:3005' });
    expect(d.ticketServiceUrl).toBe('http://localhost:3001');
    expect(d.worklogServiceUrl).toBe('http://localhost:3005');
  });
```

- [ ] **Шаг 2.** `cd services/remote-bridge && pnpm exec jest src/config.spec.ts` — падает.
- [ ] **Шаг 3. Код.** В `schema` после `ENGINEER_SERVICE_URL`:

```ts
  /** ticket-service и worklog-service: итоги сеансов Remote пишутся от имени сотрудника. */
  TICKET_SERVICE_URL: url.default('http://ticket-service:3001'),
  WORKLOG_SERVICE_URL: url.default('http://worklog-service:3005'),
```

В `BridgeConfig` — `readonly ticketServiceUrl: string; readonly worklogServiceUrl: string;`; в `loadBridgeConfig` — `ticketServiceUrl: e.TICKET_SERVICE_URL, worklogServiceUrl: e.WORKLOG_SERVICE_URL,`. В `bridge.service.spec.ts` в объект `config` добавить `ticketServiceUrl: 'http://ticket-service:3001', worklogServiceUrl: 'http://worklog-service:3005',`.

`.env.example`:

```
# ticket-service и worklog-service — итоги сеансов Remote (по умолчанию адреса из docker-compose).
TICKET_SERVICE_URL=http://localhost:3001
WORKLOG_SERVICE_URL=http://localhost:3005
```

`infra/docker-compose.prod.yml`, сервис `remote-bridge`, `environment:` — `TICKET_SERVICE_URL: http://ticket-service:3001` и `WORKLOG_SERVICE_URL: http://worklog-service:3005`.

- [ ] **Шаг 4.** `pnpm exec jest src/config.spec.ts` и `pnpm --filter @service-desk/remote-bridge typecheck` — зелёные.
- [ ] **Шаг 5. Коммит:** `git add services/remote-bridge/src/config.ts services/remote-bridge/src/config.spec.ts services/remote-bridge/src/bridge.service.spec.ts services/remote-bridge/.env.example infra/docker-compose.prod.yml && git commit -m "feat(remote-bridge): адреса ticket-service и worklog-service"`.

### Задача 9: запросы в деск от имени сотрудника

**Файлы:** создать `services/remote-bridge/src/desk-api.ts`; тест — `src/desk-api.spec.ts`.

Пропуск `sd_session` выписывается той же `serviceToken`, что для служебной учётки, но с `actorId = deskEngineerId` (как `sign_service_session(sub=…)` у Telegram-бота). ticket-service и worklog-service сами проверят активность учётки через engineer `/auth/active` и права сотрудника.

- [ ] **Шаг 1. Тест** `src/desk-api.spec.ts`:

```ts
import { createHmac } from 'node:crypto';
import { DeskApi, DeskError } from './desk-api.js';

const TENANT = '44444444-4444-4444-8444-444444444444';
const ENG = '66666666-6666-4666-8666-666666666666';
const SECRET = 's'.repeat(32);
const TICKET_ID = '77777777-7777-4777-8777-777777777777';

type Call = [string, RequestInit];
function make(responses: Array<[number, unknown]>) {
  const calls: Call[] = [];
  const fetchFn = jest.fn(async (url: string, init: RequestInit) => {
    calls.push([url, init]);
    const [status, body] = responses.shift() ?? [200, {}];
    return new Response(JSON.stringify(body), { status });
  });
  const api = new DeskApi(
    { ticket: 'http://ticket-service:3001', worklog: 'http://worklog-service:3005' },
    { tenantId: TENANT, secret: SECRET },
    fetchFn as unknown as typeof fetch,
    () => 1_000,
  );
  return { api, calls };
}
function claimsOf(init: RequestInit): Record<string, unknown> {
  const cookie = (init.headers as Record<string, string>).cookie ?? '';
  const [body, sig] = cookie.replace('sd_session=', '').split('.') as [string, string];
  expect(createHmac('sha256', SECRET).update(body).digest('base64url')).toBe(sig);
  return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
}

describe('DeskApi', () => {
  it('заявка по номеру — от имени сотрудника', async () => {
    const { api, calls } = make([[200, { id: TICKET_ID, number: 1024, title: 'x' }]]);
    await expect(api.ticketByNumber(ENG, 1024)).resolves.toEqual({ id: TICKET_ID, number: 1024 });
    const [url, init] = calls[0] as Call;
    expect(url).toBe('http://ticket-service:3001/tickets/by-number/1024');
    expect(claimsOf(init)).toMatchObject({ sub: ENG, tid: TENANT, exp: 1_300 });
    expect(init.redirect).toBe('error');
  });

  it('создание заявки, списание и комментарий — нужные адреса и тела', async () => {
    const { api, calls } = make([[201, { id: TICKET_ID, number: 7 }], [201, { id: 'te' }], [201, { id: 'c' }]]);
    const key = 'remote:0f8fad5b-d9cb-469f-a165-70867728950e';
    await expect(api.createTicket(ENG, { title: 'T', requesterId: ENG, assigneeId: ENG, channel: 'api', idempotencyKey: key }))
      .resolves.toEqual({ id: TICKET_ID, number: 7 });
    await api.logTime(ENG, { ticketId: TICKET_ID, durationMinutes: 30, description: 'd', workedAt: '2026-12-21T10:00:00.000Z', idempotencyKey: key });
    await api.addComment(ENG, TICKET_ID, { body: 'b', isInternal: false, idempotencyKey: key });
    expect(calls.map(([u, i]) => `${i.method} ${u}`)).toEqual([
      'POST http://ticket-service:3001/tickets',
      'POST http://worklog-service:3005/time-entries',
      `POST http://ticket-service:3001/tickets/${TICKET_ID}/comments`,
    ]);
    expect(JSON.parse(String(calls[1]?.[1].body))).toMatchObject({ durationMinutes: 30, idempotencyKey: key });
    expect(JSON.parse(String(calls[2]?.[1].body))).toEqual({ body: 'b', isInternal: false, idempotencyKey: key });
  });

  it('ответ не 2xx — DeskError со статусом и текстом деска', async () => {
    const { api } = make([[404, { statusCode: 404, message: 'Ticket #9 not found' }], [403, { message: ['a', 'b'] }]]);
    await expect(api.ticketByNumber(ENG, 9)).rejects.toEqual(new DeskError(404, 'Ticket #9 not found'));
    await expect(api.ticketByNumber(ENG, 9)).rejects.toMatchObject({ status: 403, message: 'a; b' });
  });

  it('испорченный ответ о заявке — DeskError 502 (повторим позже)', async () => {
    const { api } = make([[200, { number: 'x' }]]);
    await expect(api.ticketByNumber(ENG, 1)).rejects.toMatchObject({ status: 502 });
  });

  it('сетевая ошибка пробрасывается как есть', async () => {
    const fetchFn = jest.fn().mockRejectedValue(new TypeError('fetch failed'));
    const api = new DeskApi({ ticket: 'http://t', worklog: 'http://w' }, { tenantId: TENANT, secret: SECRET }, fetchFn as never);
    await expect(api.ticketByNumber(ENG, 1)).rejects.toBeInstanceOf(TypeError);
  });
});
```

- [ ] **Шаг 2.** `cd services/remote-bridge && pnpm exec jest src/desk-api.spec.ts` — падает: нет модуля.
- [ ] **Шаг 3. Код** `src/desk-api.ts`:

```ts
import { z } from 'zod';
import { serviceToken } from './service-token.js';

const TIMEOUT_MS = 15_000;

/** Деск ответил не 2xx. status 502 — деск вернул неожиданный ответ. */
export class DeskError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface DeskTicket {
  readonly id: string;
  readonly number: number;
}
export interface NewTicket {
  title: string;
  requesterId: string;
  assigneeId: string;
  clientCompanyId?: string;
  channel: 'api';
  idempotencyKey: string;
}
export interface NewTimeEntry {
  ticketId: string;
  durationMinutes: number;
  description: string;
  workedAt: string;
  idempotencyKey: string;
}
export interface NewComment {
  body: string;
  isInternal: false;
  idempotencyKey: string;
}

const ticketSchema = z.object({ id: z.string().uuid(), number: z.number().int().positive() });

function deskMessage(json: unknown, status: number): string {
  const message = (json as { message?: unknown } | null)?.message;
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) return message.map(String).join('; ');
  return `ответ ${status}`;
}

/**
 * Запросы в ticket-service и worklog-service от имени сотрудника деска: короткий
 * `sd_session` с его `sub`, подписанный общим AUTH_SESSION_SECRET. Права и
 * активность учётки проверяет сам деск.
 */
export class DeskApi {
  constructor(
    private readonly urls: { ticket: string; worklog: string },
    private readonly auth: { tenantId: string; secret: string },
    private readonly fetchFn: typeof fetch = fetch,
    private readonly nowSeconds: () => number = () => Math.floor(Date.now() / 1000),
  ) {}

  async ticketByNumber(engineerId: string, ticketNumber: number): Promise<DeskTicket> {
    return this.ticket(await this.call(engineerId, 'GET', `${this.urls.ticket}/tickets/by-number/${ticketNumber}`));
  }

  async createTicket(engineerId: string, body: NewTicket): Promise<DeskTicket> {
    return this.ticket(await this.call(engineerId, 'POST', `${this.urls.ticket}/tickets`, body));
  }

  async logTime(engineerId: string, body: NewTimeEntry): Promise<void> {
    await this.call(engineerId, 'POST', `${this.urls.worklog}/time-entries`, body);
  }

  async addComment(engineerId: string, ticketId: string, body: NewComment): Promise<void> {
    await this.call(engineerId, 'POST', `${this.urls.ticket}/tickets/${encodeURIComponent(ticketId)}/comments`, body);
  }

  private ticket(json: unknown): DeskTicket {
    const parsed = ticketSchema.safeParse(json);
    if (!parsed.success) throw new DeskError(502, 'ticket-service вернул неожиданный ответ о заявке');
    return { id: parsed.data.id, number: parsed.data.number };
  }

  private async call(engineerId: string, method: string, url: string, body?: unknown): Promise<unknown> {
    const token = serviceToken(
      { actorId: engineerId, tenantId: this.auth.tenantId, secret: this.auth.secret },
      this.nowSeconds(),
    );
    const res = await this.fetchFn(url, {
      method,
      headers: {
        cookie: `sd_session=${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      // Пропуск сотрудника не должен уйти по перенаправлению.
      redirect: 'error',
    });
    const json = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) throw new DeskError(res.status, deskMessage(json, res.status));
    return json;
  }
}
```

- [ ] **Шаг 4.** Тот же запуск — проходит.
- [ ] **Шаг 5. Коммит:** `git add services/remote-bridge/src/desk-api.ts services/remote-bridge/src/desk-api.spec.ts && git commit -m "feat(remote-bridge): запросы в деск от имени сотрудника"`.

### Задача 10: разбор элементов очереди, тексты, классификация ошибок

**Файлы:** создать `services/remote-bridge/src/session-items.ts`; тест — `src/session-items.spec.ts`.

- [ ] **Шаг 1. Тест** `src/session-items.spec.ts`:

```ts
import { DeskError } from './desk-api.js';
import { commentText, failureReason, parseSessionItem, sessionSummary } from './session-items.js';

const SESSION = '0f8fad5b-d9cb-469f-a165-70867728950e';
const ATTEMPT = '9b2e1c4d-5a6f-4b7c-8d9e-0f1a2b3c4d5e';
const ENG = '66666666-6666-4666-8666-666666666666';
const COMPANY = '88888888-8888-4888-8888-888888888888';
const FINISHED = {
  sessionId: SESSION, attemptId: ATTEMPT, ticketNumber: 1024, deskEngineerId: ENG, minutes: 30,
  startedAt: '2026-12-21T07:05:00.000Z', endedAt: '2026-12-21T07:33:00.000Z', device: 'БУХ-03', note: 'Почистил очередь печати',
};

describe('parseSessionItem', () => {
  it('session.finished', () => {
    expect(parseSessionItem('session.finished', FINISHED)).toEqual({ ok: true, item: { kind: 'finished', ...FINISHED } });
  });
  it('session.create_ticket — без номера, с companyId или null', () => {
    const { ticketNumber: _n, ...rest } = FINISHED;
    expect(parseSessionItem('session.create_ticket', { ...rest, companyId: COMPANY })).toEqual({
      ok: true, item: { kind: 'create_ticket', ...rest, companyId: COMPANY },
    });
    expect(parseSessionItem('session.create_ticket', { ...rest, companyId: null })).toMatchObject({ ok: true });
  });
  it('заметка необязательна', () => {
    const { note: _note, ...noNote } = FINISHED;
    expect(parseSessionItem('session.finished', noNote)).toMatchObject({ ok: true, item: { note: null } });
  });
  it('другой вид — null', () => {
    expect(parseSessionItem('company.changed', {})).toBeNull();
  });
  it('испорченный элемент — ошибка с сеансом и попыткой, если они читаются', () => {
    expect(parseSessionItem('session.finished', { ...FINISHED, minutes: -1 })).toMatchObject({
      ok: false, ref: { sessionId: SESSION, attemptId: ATTEMPT },
    });
    expect(parseSessionItem('session.finished', { sessionId: SESSION, minutes: 1 })).toMatchObject({ ok: false, ref: null });
  });
});

describe('тексты', () => {
  it('время — по Москве, заметка с новой строки', () => {
    const parsed = parseSessionItem('session.finished', FINISHED);
    if (!parsed?.ok) throw new Error('не разобрано');
    expect(sessionSummary(parsed.item)).toBe('Удалённое подключение к ПК БУХ-03, 10:05–10:33 (МСК), 30 мин');
    expect(commentText(parsed.item)).toBe('Удалённое подключение к ПК БУХ-03, 10:05–10:33 (МСК), 30 мин\nПочистил очередь печати');
  });
  it('без заметки — одна строка', () => {
    const parsed = parseSessionItem('session.finished', { ...FINISHED, note: '  ' });
    if (!parsed?.ok) throw new Error('не разобрано');
    expect(commentText(parsed.item)).toBe('Удалённое подключение к ПК БУХ-03, 10:05–10:33 (МСК), 30 мин');
  });
});

describe('failureReason', () => {
  it('повтор бессмыслен — понятный текст', () => {
    expect(failureReason(new DeskError(404, 'x'), 1024)).toBe('Заявка №1024 не найдена в Service Desk');
    expect(failureReason(new DeskError(401, 'x'))).toBe('Учётная запись сотрудника в Service Desk отключена');
    expect(failureReason(new DeskError(403, 'Списывать … только за сегодня и вчера'))).toBe('Service Desk отказал: Списывать … только за сегодня и вчера');
    expect(failureReason(new DeskError(409, 'Время по заявке выплаченного периода нельзя изменять'))).toContain('выплаченного периода');
    expect(failureReason(new DeskError(400, 'x'.repeat(500)))?.length).toBe(300);
  });
  it('сеть, 5xx, 408, 429 — null (повторить позже)', () => {
    for (const err of [new TypeError('fetch failed'), new DeskError(500, 'x'), new DeskError(502, 'x'), new DeskError(408, 'x'), new DeskError(429, 'x')]) {
      expect(failureReason(err)).toBeNull();
    }
  });
});
```

- [ ] **Шаг 2.** `cd services/remote-bridge && pnpm exec jest src/session-items.spec.ts` — падает.
- [ ] **Шаг 3. Код** `src/session-items.ts`:

```ts
import { z } from 'zod';
import { DeskError } from './desk-api.js';

const MAX_ERROR = 300;
/** Ответы деска, после которых повтор того же запроса не поможет. */
const PERMANENT = new Set([400, 401, 403, 404, 409, 422]);

const ref = z.object({ sessionId: z.string().uuid(), attemptId: z.string().uuid() });
const base = ref.extend({
  deskEngineerId: z.string().uuid(),
  minutes: z.number().int().min(0).max(240),
  startedAt: z.string().datetime({ offset: true }),
  endedAt: z.string().datetime({ offset: true }),
  device: z.string().trim().min(1).max(200),
  note: z.string().max(2000).nullish().transform((v) => v ?? null),
});
const finishedSchema = base.extend({ ticketNumber: z.number().int().positive() });
const createSchema = base.extend({ companyId: z.string().uuid().nullable() });

export type FinishedItem = z.infer<typeof finishedSchema> & { kind: 'finished' };
export type CreateTicketItem = z.infer<typeof createSchema> & { kind: 'create_ticket' };
export type SessionItem = FinishedItem | CreateTicketItem;
/** Сеанс и попытка: по ним Remote принимает итог. */
export type AttemptRef = z.infer<typeof ref>;
export type ParsedItem = { ok: true; item: SessionItem } | { ok: false; ref: AttemptRef | null; error: string };

/** Элемент очереди Remote; null — вид не наш (подтверждаем, как раньше). */
export function parseSessionItem(kind: string, payload: unknown): ParsedItem | null {
  if (kind === 'session.finished') return wrap(finishedSchema.safeParse(payload), 'finished', payload);
  if (kind === 'session.create_ticket') return wrap(createSchema.safeParse(payload), 'create_ticket', payload);
  return null;
}

function wrap<T extends object>(
  result: z.SafeParseReturnType<unknown, T>,
  kind: SessionItem['kind'],
  payload: unknown,
): ParsedItem {
  if (result.success) return { ok: true, item: { kind, ...result.data } as SessionItem };
  const id = ref.safeParse(payload);
  const issue = result.error.issues[0];
  return {
    ok: false,
    ref: id.success ? { sessionId: id.data.sessionId, attemptId: id.data.attemptId } : null,
    error: `Переходник не смог разобрать итог сеанса: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim().slice(0, MAX_ERROR),
  };
}

const hhmm = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit', hour12: false });

/** «Удалённое подключение к ПК <device>, <ЧЧ:ММ>–<ЧЧ:ММ> (МСК), <N> мин». */
export function sessionSummary(item: SessionItem): string {
  const from = hhmm.format(new Date(item.startedAt));
  const to = hhmm.format(new Date(item.endedAt));
  return `Удалённое подключение к ПК ${item.device}, ${from}–${to} (МСК), ${item.minutes} мин`;
}

/** Комментарий в заявку: итог и, с новой строки, заметка инженера. */
export function commentText(item: SessionItem): string {
  const note = item.note?.trim();
  return note ? `${sessionSummary(item)}\n${note}` : sessionSummary(item);
}

/** Текст для Remote, если повтор бессмыслен; null — временный сбой, повторить на следующем обмене. */
export function failureReason(err: unknown, ticketNumber?: number): string | null {
  if (!(err instanceof DeskError) || !PERMANENT.has(err.status)) return null;
  if (err.status === 404 && ticketNumber !== undefined) return `Заявка №${ticketNumber} не найдена в Service Desk`;
  if (err.status === 401) return 'Учётная запись сотрудника в Service Desk отключена';
  return `Service Desk отказал: ${err.message}`.slice(0, MAX_ERROR);
}
```

- [ ] **Шаг 4.** Тот же запуск — проходит.
- [ ] **Шаг 5. Коммит:** `git add services/remote-bridge/src/session-items.ts services/remote-bridge/src/session-items.spec.ts && git commit -m "feat(remote-bridge): разбор итогов сеансов Remote"`.

### Задача 11: итог сеанса в Remote

**Файлы:** изменить `services/remote-bridge/src/remote-client.ts`; тест — `src/remote-client.spec.ts`.

- [ ] **Шаг 1. Тест.** Дописать в `src/remote-client.spec.ts`:

```ts
it('итог сеанса — POST /sessions/:id/result с attemptId и ok/ticketNumber или ok/error', async () => {
  const calls: [string, RequestInit][] = [];
  const fetchFn = async (url: string, init: RequestInit): Promise<Response> => {
    calls.push([url, init]);
    return ok({});
  };
  const client = new RemoteClient('https://r.test', 'KEY', fetchFn as unknown as typeof fetch);
  const attemptId = '9b2e1c4d-5a6f-4b7c-8d9e-0f1a2b3c4d5e';
  await client.sessionResult('0f8fad5b-d9cb-469f-a165-70867728950e', { attemptId, ok: true, ticketNumber: 1024 });
  await client.sessionResult('0f8fad5b-d9cb-469f-a165-70867728950e', { attemptId, ok: false, error: 'Заявка №1 не найдена' });
  expect(calls[0]?.[0]).toBe('https://r.test/api/integration/desk/sessions/0f8fad5b-d9cb-469f-a165-70867728950e/result');
  expect(calls[0]?.[1].method).toBe('POST');
  expect(JSON.parse(String(calls[0]?.[1].body))).toEqual({ attemptId, ok: true, ticketNumber: 1024 });
  expect(JSON.parse(String(calls[1]?.[1].body))).toEqual({ attemptId, ok: false, error: 'Заявка №1 не найдена' });
});
```

- [ ] **Шаг 2.** `cd services/remote-bridge && pnpm exec jest src/remote-client.spec.ts` — падает.
- [ ] **Шаг 3. Код.** В `remote-client.ts`:

```ts
/** Итог сеанса: заявка, куда записано, или понятная причина отказа (до 300 знаков). */
export type SessionVerdict = { ok: true; ticketNumber: number } | { ok: false; error: string };
/** Итог для Remote — всегда с попыткой: устаревшую Remote игнорирует (200). */
export type SessionResult = { attemptId: string } & SessionVerdict;

// в классе RemoteClient:
  sessionResult(sessionId: string, result: SessionResult): Promise<unknown> {
    return this.call('POST', `/sessions/${encodeURIComponent(sessionId)}/result`, result);
  }
```

- [ ] **Шаг 4.** Тот же запуск — проходит.
- [ ] **Шаг 5. Коммит:** `git add services/remote-bridge/src/remote-client.ts services/remote-bridge/src/remote-client.spec.ts && git commit -m "feat(remote-bridge): отправка итога сеанса в Remote"`.

### Задача 12: обработка одного элемента очереди

**Файлы:** создать `services/remote-bridge/src/session-outbox.ts`; тест — `src/session-outbox.spec.ts`.

Итог записывается от имени сотрудника `deskEngineerId`, но только если он есть в последнем списке сотрудников с доступом к Remote (`/auth/remote-roster`): так взломанный или ошибочный Remote не сможет писать в деск от имени любого сотрудника.

- [ ] **Шаг 1. Тест** `src/session-outbox.spec.ts`:

```ts
import { DeskError } from './desk-api.js';
import { RemoteError } from './remote-client.js';
import { SessionOutbox } from './session-outbox.js';

const SESSION = '0f8fad5b-d9cb-469f-a165-70867728950e';
const ATTEMPT = '9b2e1c4d-5a6f-4b7c-8d9e-0f1a2b3c4d5e';
const ENG = '66666666-6666-4666-8666-666666666666';
const COMPANY = '88888888-8888-4888-8888-888888888888';
const TICKET = { id: '77777777-7777-4777-8777-777777777777', number: 1024 };
// Ключ повтора — по попытке, а не по сеансу: перепривязка после неудачи идёт с новым ключом.
const KEY = `remote:${ATTEMPT}`;
const PAYLOAD = {
  sessionId: SESSION, attemptId: ATTEMPT, deskEngineerId: ENG, minutes: 30,
  startedAt: '2026-12-21T07:05:00.000Z', endedAt: '2026-12-21T07:33:00.000Z', device: 'БУХ-03', note: null,
};
const finished = { id: '1', kind: 'session.finished', payload: { ...PAYLOAD, ticketNumber: 1024 } };
const create = { id: '2', kind: 'session.create_ticket', payload: { ...PAYLOAD, companyId: COMPANY } };
const ROSTER = new Set([ENG]);

function setup() {
  const desk = {
    ticketByNumber: jest.fn().mockResolvedValue(TICKET),
    createTicket: jest.fn().mockResolvedValue({ id: TICKET.id, number: 2048 }),
    logTime: jest.fn().mockResolvedValue(undefined),
    addComment: jest.fn().mockResolvedValue(undefined),
  };
  const remote = { sessionResult: jest.fn().mockResolvedValue({}) };
  return { desk, remote, outbox: new SessionOutbox(desk, remote) };
}

describe('SessionOutbox', () => {
  it('session.finished: заявка по номеру, списание, комментарий, итог — и подтверждение', async () => {
    const { desk, remote, outbox } = setup();
    await expect(outbox.handle(finished, ROSTER)).resolves.toBe('ack');
    expect(desk.ticketByNumber).toHaveBeenCalledWith(ENG, 1024);
    expect(desk.logTime).toHaveBeenCalledWith(ENG, {
      ticketId: TICKET.id, durationMinutes: 30, workedAt: '2026-12-21T07:05:00.000Z', idempotencyKey: KEY,
      description: 'Удалённое подключение к ПК БУХ-03, 10:05–10:33 (МСК), 30 мин',
    });
    expect(desk.addComment).toHaveBeenCalledWith(ENG, TICKET.id, {
      body: 'Удалённое подключение к ПК БУХ-03, 10:05–10:33 (МСК), 30 мин', isInternal: false, idempotencyKey: KEY,
    });
    expect(remote.sessionResult).toHaveBeenCalledWith(SESSION, { attemptId: ATTEMPT, ok: true, ticketNumber: 1024 });
  });

  it('session.create_ticket: заявка на сотрудника и клиента, затем как finished с её номером', async () => {
    const { desk, remote, outbox } = setup();
    await expect(outbox.handle(create, ROSTER)).resolves.toBe('ack');
    expect(desk.createTicket).toHaveBeenCalledWith(ENG, {
      title: 'Удалённое подключение к ПК БУХ-03', requesterId: ENG, assigneeId: ENG,
      clientCompanyId: COMPANY, channel: 'api', idempotencyKey: KEY,
    });
    expect(desk.ticketByNumber).not.toHaveBeenCalled();
    expect(desk.logTime).toHaveBeenCalled();
    expect(remote.sessionResult).toHaveBeenCalledWith(SESSION, { attemptId: ATTEMPT, ok: true, ticketNumber: 2048 });
  });

  it('create_ticket без клиента — заявка без clientCompanyId', async () => {
    const { desk, outbox } = setup();
    await outbox.handle({ ...create, payload: { ...PAYLOAD, companyId: null } }, ROSTER);
    expect(desk.createTicket.mock.calls[0][1]).not.toHaveProperty('clientCompanyId');
  });

  it('0 минут — без списания, комментарий есть', async () => {
    const { desk, outbox } = setup();
    await outbox.handle({ ...finished, payload: { ...finished.payload, minutes: 0 } }, ROSTER);
    expect(desk.logTime).not.toHaveBeenCalled();
    expect(desk.addComment).toHaveBeenCalled();
  });

  it('заявки нет — итог ok:false и подтверждение', async () => {
    const { desk, remote, outbox } = setup();
    desk.ticketByNumber.mockRejectedValueOnce(new DeskError(404, 'not found'));
    await expect(outbox.handle(finished, ROSTER)).resolves.toBe('ack');
    expect(remote.sessionResult).toHaveBeenCalledWith(SESSION, {
      attemptId: ATTEMPT, ok: false, error: 'Заявка №1024 не найдена в Service Desk',
    });
    expect(desk.logTime).not.toHaveBeenCalled();
  });

  it('деск недоступен или 5xx — без итога, повтор', async () => {
    for (const err of [new TypeError('fetch failed'), new DeskError(503, 'x')]) {
      const { desk, remote, outbox } = setup();
      desk.addComment.mockRejectedValueOnce(err);
      await expect(outbox.handle(finished, ROSTER)).resolves.toBe('retry');
      expect(remote.sessionResult).not.toHaveBeenCalled();
    }
  });

  it('сотрудника нет в списке с доступом — ok:false, в деск ничего не пишется', async () => {
    const { desk, remote, outbox } = setup();
    await expect(outbox.handle(finished, new Set())).resolves.toBe('ack');
    expect(desk.ticketByNumber).not.toHaveBeenCalled();
    expect(remote.sessionResult).toHaveBeenCalledWith(SESSION, {
      attemptId: ATTEMPT, ok: false, error: 'У сотрудника нет права на удалённый доступ в Service Desk',
    });
  });

  it('список сотрудников ещё не загружен — повтор', async () => {
    const { desk, outbox } = setup();
    await expect(outbox.handle(finished, null)).resolves.toBe('retry');
    expect(desk.ticketByNumber).not.toHaveBeenCalled();
  });

  it('неизвестный вид — подтверждается без действий', async () => {
    const { desk, remote, outbox } = setup();
    await expect(outbox.handle({ id: '9', kind: 'other', payload: {} }, ROSTER)).resolves.toBe('ack');
    expect(desk.ticketByNumber).not.toHaveBeenCalled();
    expect(remote.sessionResult).not.toHaveBeenCalled();
  });

  it('испорченный элемент — ok:false, если читаются сеанс и попытка; иначе просто подтверждение', async () => {
    const { remote, outbox } = setup();
    await expect(outbox.handle({ ...finished, payload: { sessionId: SESSION, attemptId: ATTEMPT } }, ROSTER)).resolves.toBe('ack');
    expect(remote.sessionResult).toHaveBeenCalledWith(SESSION, expect.objectContaining({ attemptId: ATTEMPT, ok: false }));
    remote.sessionResult.mockClear();
    await expect(outbox.handle({ ...finished, payload: {} }, ROSTER)).resolves.toBe('ack');
    expect(remote.sessionResult).not.toHaveBeenCalled();
  });

  it('Remote не принял итог: 4xx (в т. ч. 409 — противоположный итог той же попытки) — подтвердить и в лог, 5xx и сеть — повтор', async () => {
    const cases: Array<[unknown, string]> = [
      [new RemoteError(404, 'нет сеанса'), 'ack'],
      [new RemoteError(409, 'по этой попытке уже принят противоположный итог'), 'ack'],
      [new RemoteError(429, 'много'), 'retry'],
      [new RemoteError(503, 'x'), 'retry'],
      [new TypeError('fetch failed'), 'retry'],
    ];
    for (const [err, outcome] of cases) {
      const { remote, outbox } = setup();
      remote.sessionResult.mockRejectedValueOnce(err);
      await expect(outbox.handle(finished, ROSTER)).resolves.toBe(outcome);
    }
  });
});
```

- [ ] **Шаг 2.** `cd services/remote-bridge && pnpm exec jest src/session-outbox.spec.ts` — падает.
- [ ] **Шаг 3. Код** `src/session-outbox.ts`:

```ts
import { Logger } from '@nestjs/common';
import type { DeskApi, DeskTicket } from './desk-api.js';
import { type OutboxItem, RemoteError, type RemoteClient, type SessionVerdict } from './remote-client.js';
import {
  type AttemptRef,
  commentText,
  failureReason,
  parseSessionItem,
  type SessionItem,
  sessionSummary,
} from './session-items.js';

export type Outcome = 'ack' | 'retry';
type Desk = Pick<DeskApi, 'ticketByNumber' | 'createTicket' | 'logTime' | 'addComment'>;
type Remote = Pick<RemoteClient, 'sessionResult'>;

const NO_ACCESS = 'У сотрудника нет права на удалённый доступ в Service Desk';

/**
 * Один элемент очереди Remote → действия в деске от имени сотрудника → итог в Remote.
 * 'ack' — элемент можно подтверждать; 'retry' — оставить в очереди до следующего обмена.
 * Повтор безопасен: заявка, списание и комментарий создаются с ключом remote:<attemptId>;
 * новая попытка (перепривязка в Remote) приходит с новым attemptId и не упирается в прошлую.
 */
export class SessionOutbox {
  private readonly logger = new Logger(SessionOutbox.name);

  constructor(
    private readonly desk: Desk,
    private readonly remote: Remote,
  ) {}

  async handle(item: OutboxItem, engineers: ReadonlySet<string> | null): Promise<Outcome> {
    const parsed = parseSessionItem(item.kind, item.payload);
    if (parsed === null) {
      this.logger.warn(`Неизвестный вид элемента очереди Remote: ${item.kind} — подтверждаем`);
      return 'ack';
    }
    if (!parsed.ok) {
      this.logger.warn(`Элемент очереди ${item.id}: ${parsed.error}`);
      return parsed.ref ? this.report(parsed.ref, { ok: false, error: parsed.error }) : 'ack';
    }
    const session = parsed.item;
    if (engineers === null) return 'retry';
    if (!engineers.has(session.deskEngineerId)) return this.report(session, { ok: false, error: NO_ACCESS });

    let result: SessionVerdict;
    try {
      result = { ok: true, ticketNumber: await this.apply(session) };
    } catch (err) {
      const reason = failureReason(err, session.kind === 'finished' ? session.ticketNumber : undefined);
      if (reason === null) {
        this.logger.warn(`Итог сеанса ${session.sessionId} не записан, повтор позже: ${String(err instanceof Error ? err.message : err)}`);
        return 'retry';
      }
      result = { ok: false, error: reason };
    }
    return this.report(session, result);
  }

  private async apply(session: SessionItem): Promise<number> {
    const key = `remote:${session.attemptId}`;
    const engineer = session.deskEngineerId;
    const ticket: DeskTicket =
      session.kind === 'finished'
        ? await this.desk.ticketByNumber(engineer, session.ticketNumber)
        : await this.desk.createTicket(engineer, {
            title: `Удалённое подключение к ПК ${session.device}`,
            requesterId: engineer,
            assigneeId: engineer,
            ...(session.companyId ? { clientCompanyId: session.companyId } : {}),
            channel: 'api',
            idempotencyKey: key,
          });
    if (session.minutes > 0) {
      await this.desk.logTime(engineer, {
        ticketId: ticket.id,
        durationMinutes: session.minutes,
        description: sessionSummary(session),
        workedAt: session.startedAt,
        idempotencyKey: key,
      });
    }
    await this.desk.addComment(engineer, ticket.id, { body: commentText(session), isInternal: false, idempotencyKey: key });
    return ticket.number;
  }

  /**
   * Итог в Remote с попыткой. Повтор и устаревшую попытку Remote принимает (200). Отказ 4xx
   * (кроме 408/429; 409 — противоположный итог той же попытки) повтором не исправить —
   * подтверждаем и пишем в журнал.
   */
  private async report({ sessionId, attemptId }: AttemptRef, verdict: SessionVerdict): Promise<Outcome> {
    try {
      await this.remote.sessionResult(sessionId, { attemptId, ...verdict });
      return 'ack';
    } catch (err) {
      const status = err instanceof RemoteError ? err.status : 0;
      const final = status >= 400 && status < 500 && status !== 408 && status !== 429;
      this.logger.warn(`Remote не принял итог сеанса ${sessionId} (${status || 'сеть'}): ${String(err instanceof Error ? err.message : err)}`);
      return final ? 'ack' : 'retry';
    }
  }
}
```

- [ ] **Шаг 4.** Тот же запуск — проходит.
- [ ] **Шаг 5. Коммит:** `git add services/remote-bridge/src/session-outbox.ts services/remote-bridge/src/session-outbox.spec.ts && git commit -m "feat(remote-bridge): обработка итогов сеансов Remote"`.

### Задача 13: обмен разбирает очередь вместо «подтвердить всё»

**Файлы:** изменить `services/remote-bridge/src/bridge.service.ts`, `src/app.module.ts`, `README.md`; тест — `src/bridge.service.spec.ts`.

Элементы обрабатываются по порядку; первый `retry` останавливает разбор (деск, скорее всего, недоступен — остальные подождут; порядок сохраняется). Подтверждаются только обработанные до него.

- [ ] **Шаг 1. Тест.** В `bridge.service.spec.ts`: `setup` получает обработчик и передаёт его пятым аргументом (перед часами):

```ts
  const outbox = { handle: jest.fn().mockResolvedValue('ack') };
  const svc = new BridgeService(
    config,
    remote as unknown as RemoteClient,
    directory as unknown as CompanyDirectory,
    roster as unknown as EngineerRoster,
    outbox as unknown as SessionOutbox,
    () => clock.t,
  );
  return { svc, remote, directory, roster, outbox, clock };
```

(в тип возврата `setup` — `outbox: { handle: jest.Mock }`, импорт `type SessionOutbox`; `sessionResult: jest.fn()` — в объект `remote`). Новые тесты в `describe('обмен с Remote')`:

```ts
  it('каждый элемент — в обработчик со списком сотрудников; подтверждаются обработанные', async () => {
    const { svc, remote, outbox } = setup();
    remote.pullOutbox.mockResolvedValueOnce([
      { id: '1', kind: 'session.finished', payload: {} },
      { id: '2', kind: 'session.create_ticket', payload: {} },
    ]);
    await svc.tick();
    expect(outbox.handle).toHaveBeenCalledTimes(2);
    expect(outbox.handle.mock.calls[0][1]).toEqual(new Set(['e1']));
    expect(remote.ack).toHaveBeenCalledWith(['1', '2']);
  });

  it('первый retry останавливает разбор; подтверждаются только элементы до него', async () => {
    const { svc, remote, outbox } = setup();
    remote.pullOutbox.mockResolvedValueOnce([
      { id: '1', kind: 'session.finished', payload: {} },
      { id: '2', kind: 'session.finished', payload: {} },
      { id: '3', kind: 'session.finished', payload: {} },
    ]);
    outbox.handle.mockResolvedValueOnce('ack').mockResolvedValueOnce('retry');
    await svc.tick();
    expect(outbox.handle).toHaveBeenCalledTimes(2);
    expect(remote.ack).toHaveBeenCalledWith(['1']);
  });

  it('ничего не обработано — ack не вызывается', async () => {
    const { svc, remote, outbox } = setup();
    remote.pullOutbox.mockResolvedValueOnce([{ id: '1', kind: 'session.finished', payload: {} }]);
    outbox.handle.mockResolvedValueOnce('retry');
    await svc.tick();
    expect(remote.ack).not.toHaveBeenCalled();
  });

  it('список сотрудников не загрузился ни разу — обработчик получает null', async () => {
    const { svc, remote, roster, outbox } = setup();
    roster.engineers.mockRejectedValueOnce(new Error('403'));
    remote.pullOutbox.mockResolvedValueOnce([{ id: '1', kind: 'session.finished', payload: {} }]);
    await svc.tick();
    expect(outbox.handle).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }), null);
  });
```

Старый тест «забирает очередь и подтверждает полученные номера; пустую — не подтверждает» остаётся верным (обработчик по умолчанию отвечает `ack`).

- [ ] **Шаг 2.** `cd services/remote-bridge && pnpm exec jest src/bridge.service.spec.ts` — падает.
- [ ] **Шаг 3. Код.** `bridge.service.ts`:

```ts
import type { SessionOutbox } from './session-outbox.js';
export const SESSION_OUTBOX = Symbol('SESSION_OUTBOX');

// поле класса:
  /** id сотрудников с доступом к Remote из последнего удачного списка; null — ещё не загружен. */
  private engineerIds: ReadonlySet<string> | null = null;

// конструктор — пятый аргумент перед часами:
    @Inject(SESSION_OUTBOX) private readonly outbox: SessionOutbox,
```

В `tick()` строки с очередью заменить на:

```ts
      await this.drainOutbox(await this.remote.pullOutbox());
```

Новый метод:

```ts
  /** Итоги сеансов по порядку; первый «повторить позже» останавливает разбор до следующего обмена. */
  private async drainOutbox(items: readonly OutboxItem[]): Promise<void> {
    const done: string[] = [];
    for (const item of items) {
      if ((await this.outbox.handle(item, this.engineerIds)) === 'retry') break;
      done.push(item.id);
    }
    if (done.length > 0) await this.remote.ack(done);
  }
```

(импорт `type OutboxItem` из `./remote-client.js`). В `tryRoster` после `await this.remote.pushEngineers(engineers);`:

```ts
      this.engineerIds = new Set(engineers.map((e) => e.id));
```

Обновить комментарий над классом: «…очередь итогов раз в 10 секунд: итоги сеансов записываются в деск от имени инженера».

`app.module.ts` — провайдер:

```ts
import { DeskApi } from './desk-api.js';
import { SessionOutbox } from './session-outbox.js';
import { SESSION_OUTBOX } from './bridge.service.js';
// …
    {
      provide: SESSION_OUTBOX,
      inject: [BRIDGE_CONFIG, REMOTE_CLIENT],
      useFactory: (c: BridgeConfig, remote: RemoteClient) =>
        new SessionOutbox(
          new DeskApi(
            { ticket: c.ticketServiceUrl, worklog: c.worklogServiceUrl },
            { tenantId: c.tenantId, secret: c.sessionSecret },
          ),
          remote,
        ),
    },
```

`README.md` переходника — новый раздел после «Сотрудники с доступом к Remote»:

```md
## Итоги сеансов

Каждый обмен переходник забирает очередь Remote и по порядку разбирает:

- `session.finished` — заявку по номеру, списание времени (`POST /time-entries`) и видимый
  клиенту комментарий; всё — от имени инженера (`deskEngineerId`).
- `session.create_ticket` — новую заявку (канал `api`, заявитель и исполнитель — инженер,
  клиент — из Remote), затем то же, что для `session.finished`.

Итог (`attemptId`, `ok` и номер заявки или причина) уходит в Remote (`POST …/sessions/:id/result`), и
только потом элемент подтверждается. Списание ставится на время начала сеанса (`workedAt = startedAt`). Деск недоступен или ответил 5xx — элемент остаётся в
очереди и повторяется на следующем обмене; дублей нет: заявка, запись времени и комментарий
создаются с ключом `remote:<attemptId>` (новая попытка — перепривязка в Remote — идёт с новым ключом). Отказ, который повтор не исправит (заявки нет,
учётка отключена, закрытый период), уходит в Remote как `ok: false` с понятным текстом.

Пишем только от имени сотрудников из последнего списка с доступом к Remote: пока список не
загружен, очередь ждёт. Адреса — `TICKET_SERVICE_URL`, `WORKLOG_SERVICE_URL` (по умолчанию
из `docker-compose.prod.yml`).
```

И в таблицу переменных добавить `TICKET_SERVICE_URL`, `WORKLOG_SERVICE_URL` в строку «compose». В разделе «Как переходник ходит в деск» дописать: «Итоги сеансов — тем же пропуском, но от имени инженера (`sub = deskEngineerId`)».

- [ ] **Шаг 4.** `pnpm --filter @service-desk/remote-bridge test` и `pnpm --filter @service-desk/remote-bridge typecheck` — зелёные.
- [ ] **Шаг 5. Коммит:** `git add services/remote-bridge && git commit -m "feat(remote-bridge): итоги сеансов Remote в заявки"`.

---

## Завершение

### Задача 14: полная проверка, ревью, журнал

**Файлы:** `ЖУРНАЛ.md`.

- [ ] **Шаг 1. Тесты и типы всех затронутых частей:**

```
pnpm --filter @service-desk/ticket-service test && pnpm --filter @service-desk/ticket-service typecheck
pnpm --filter @service-desk/worklog-service test && pnpm --filter @service-desk/worklog-service typecheck
pnpm --filter @service-desk/engineer-service test && pnpm --filter @service-desk/engineer-service typecheck
pnpm --filter @service-desk/remote-bridge test && pnpm --filter @service-desk/remote-bridge typecheck
pnpm --dir apps/web test && pnpm --dir apps/web typecheck
```

Все зелёные. Покрытие переходника: `cd services/remote-bridge && pnpm exec jest --coverage` — `desk-api.ts`, `session-items.ts`, `session-outbox.ts`, `bridge.service.ts` ≥ 80% (каталог `coverage/` не коммитить).

- [ ] **Шаг 2. Миграции на чистой базе** (локальный стенд деска): поднять Postgres, `pnpm --filter @service-desk/ticket-service build && pnpm --filter @service-desk/ticket-service db:migrate`, то же для worklog — индексы `ticket_comments_tenant_idempotency_key_uq` и `time_entries_tenant_idempotency_key_uq` созданы.

- [ ] **Шаг 3. Ревью** — агенты code-reviewer и security-reviewer по `git diff e03170fa...HEAD`. Особое внимание: переходник пишет от имени сотрудника только из списка с доступом; cookie не уходит по перенаправлению; ключ повтора нельзя использовать, чтобы прочитать чужой комментарий или запись (409). Критичное и важное исправить.

- [ ] **Шаг 4. Проверка на секреты:** `git diff e03170fa...HEAD | grep -nE "[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}|password|BEGIN .*PRIVATE"` — ничего, кроме заглушек.

- [ ] **Шаг 5. Журнал** (к выкладке; формат, который понимает `journal_announce.py`). В `ЖУРНАЛ.md` под датой выкладки:

```md
### Подключение к компьютеру клиента прямо из заявки

В шапке заявки появилась кнопка «Подключиться». Она открывает VIRTUALOFF Remote в новой вкладке сразу на компьютерах клиента этой заявки, входить заново не нужно. Когда сеанс закончится, время само спишется в заявку (с округлением вверх до 5 минут), а в заявке появится комментарий о подключении — его видит и клиент. Если подключались без заявки, в Remote можно указать номер заявки или создать новую — время и комментарий попадут туда же. Кнопку видят те, у кого есть удалённый доступ; сейчас это администраторы.
```

- [ ] **Шаг 6. Коммит:** `git add ЖУРНАЛ.md && git commit -m "docs: журнал — подключение к ПК клиента из заявки"`.

**Порядок выкладки** (из документа с решениями): ticket-service и worklog-service (миграции) → engineer-service → web → remote-bridge. Ключи повтора должны приниматься раньше, чем переходник начнёт их слать; очередь Remote до выкладки Remote пуста, поэтому переходник можно выкладывать в том же релизе. Перед выкладкой — сверка Git и PROD по `AGENTS.md` деска.

---

## Самопроверка по документу с решениями

| Требование (раздел «Деск» и «Пропуск входа») | Задача |
|---|---|
| ticket: `remote:<uuid>` при создании заявки | 1 |
| ticket: `idempotencyKey` у комментария, повтор возвращает созданный | 2 |
| worklog: `idempotencyKey` у `POST /time-entries` | 3 |
| engineer: `{ ticketNumber? }`, `next` в подписанной части, `v = 1`, без номера — как раньше | 4, 6 |
| engineer: заявка проверяется в ticket-service от имени сотрудника; нет — 404 | 5, 6 |
| web: кнопка в шапке заявки при любом `remote.*`, пустая вкладка → пропуск → переход; ошибка — закрыть и уведомить | 7 |
| bridge: `session.finished` — заявка по номеру, списание (`workedAt = startedAt`, ключ `remote:<attemptId>`, описание = первая строка комментария), комментарий `isInternal: false`, текст по образцу | 9, 10, 12 |
| bridge: итог с `attemptId`; 409 от Remote — подтвердить и в лог | 11, 12 |
| пропуск: `next` = `/from-ticket?ticket=<n>`, `&company=<uuid>` — только если у заявки есть клиент | 4, 6 |
| bridge: `session.create_ticket` — заявка с заявителем и исполнителем = инженер, клиент, `channel: api`, ключ | 12 |
| bridge: итог в Remote, затем подтверждение | 11, 12, 13 |
| bridge: 404 / 401 / 403 / закрытый период — `ok: false`; деск недоступен или 5xx — без подтверждения | 10, 12, 13 |
| Тесты деска: ключи повторов, `next`, кнопка, разбор очереди | 1–13 |
