import type { ReactNode } from "react";
import { DEFAULT_WORK_HOURS, type Rules, rulesProblem, withRule } from "../../domain/rules";
import { Button } from "../../ui/Button";
import { ErrorText } from "../../ui/Field";
import { Toggle } from "../../ui/Toggle";
import { WorkHoursField } from "./WorkHoursField";

function Rule({ children, hint }: { children: ReactNode; hint: string }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-control bg-page px-3 py-2.5">
      {children}
      <p className="text-xs text-ink-muted">{hint}</p>
    </div>
  );
}

interface RulesFormProps {
  readonly title: string;
  /** Чьи это правила: общие, свои у клиента или общие, действующие на клиента. */
  readonly note: string;
  readonly rules: Rules;
  readonly canEdit: boolean;
  readonly dirty: boolean;
  readonly busy: boolean;
  readonly saved: boolean;
  readonly error: string;
  readonly onChange: (rules: Rules) => void;
  readonly onSave: () => void;
  /** Есть только у клиента со своими правилами. */
  readonly onReset?: () => void;
}

/** Форма правил: согласие, серверы, номер заявки, файлы, рабочие часы. Не администратору — только просмотр. */
export function RulesForm({ title, note, rules, canEdit, dirty, busy, saved, error, onChange, onSave, onReset }: RulesFormProps) {
  const locked = !canEdit || busy;
  const change = (part: Partial<Rules>) => onChange(withRule(rules, part));
  const problem = rulesProblem(rules);
  return (
    <section aria-label={`Правила: ${title}`} className="flex min-w-0 flex-[2_1_380px] flex-col gap-3 rounded-item border border-line bg-white p-4">
      <div>
        <h3 className="text-[15px] font-semibold">{title}</h3>
        <p className="text-xs text-ink-muted">{note}</p>
      </div>
      <Rule
        hint={
          rules.askConsent
            ? "На ПК появится окно «Разрешить / Отклонить», без ответа за 30 секунд — отказ."
            : "Подключение без пароля проходит сразу; пользователь видит плашку «Идёт подключение» и может его прервать."
        }
      >
        <Toggle label="Спрашивать разрешение у пользователя ПК" checked={rules.askConsent} disabled={locked} onChange={(askConsent) => change({ askConsent })} />
      </Rule>
      <Rule hint="Выключено — к серверам из консоли без пароля не подключается никто. Обычный инженер к серверам не подключается в любом случае.">
        <Toggle
          label="Старшие и администраторы подключаются к серверам"
          checked={rules.serversUnattended}
          disabled={locked}
          onChange={(serversUnattended) => change({ serversUnattended })}
        />
      </Rule>
      <Rule hint={rules.serversUnattended ? "Без номера консоль спросит его перед подключением." : "Доступно, когда подключение к серверам включено."}>
        <Toggle
          label="К серверу — только с номером заявки"
          checked={rules.serverTicketRequired}
          disabled={locked || !rules.serversUnattended}
          onChange={(serverTicketRequired) => change({ serverTicketRequired })}
        />
      </Rule>
      {/* Старый сервис этого правила не знает и сохранить его не сможет. */}
      {rules.filesAllowed !== undefined && (
        <Rule
          hint={
            rules.filesAllowed
              ? "Файлы можно отправлять на компьютер клиента и забирать с него."
              : "Файлы не передаются ни в одну сторону при любом входе, текст в буфере обмена работает. Нужна новая программа на ПК: где она старая, в карточке компьютера будет пометка."
          }
        >
          <Toggle label="Передача файлов" checked={rules.filesAllowed} disabled={locked} onChange={(filesAllowed) => change({ filesAllowed })} />
        </Rule>
      )}
      <Rule hint="Подключаться можно в любое время — сеанс только получит пометку в журнале.">
        <Toggle
          label="Помечать сеансы вне рабочих часов"
          checked={rules.workHours !== null}
          disabled={locked}
          onChange={(on) => change({ workHours: on ? DEFAULT_WORK_HOURS : null })}
        />
        {rules.workHours && <WorkHoursField value={rules.workHours} disabled={locked} onChange={(workHours) => change({ workHours })} />}
      </Rule>
      <ErrorText>{problem ?? error}</ErrorText>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" disabled={busy || !dirty || problem !== null} onClick={onSave}>
            {busy ? "Сохраняем…" : "Сохранить"}
          </Button>
          {onReset && (
            <Button disabled={busy} onClick={onReset}>
              Вернуть по умолчанию
            </Button>
          )}
          {saved && (
            <span role="status" className="text-[13px] text-brand-darker">
              Сохранено
            </span>
          )}
        </div>
      )}
    </section>
  );
}
