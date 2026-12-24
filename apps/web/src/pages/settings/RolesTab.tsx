import { useLoad } from "../../api/ApiContext";
import type { PermissionTable } from "../../api/types";
import { TONES } from "../../ui/Badge";
import { Card } from "../../ui/Card";
import { StateView } from "../../ui/StateView";

const TITLE = "Права сотрудников";

function RightsTable({ table }: { table: PermissionTable }) {
  return (
    <div className="overflow-x-auto">
      <table aria-label={TITLE} className="data-table min-w-[420px]">
        <thead>
          <tr>
            <th scope="col">Право</th>
            {table.roles.map((role) => (
              <th key={role.id} scope="col">
                {role.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.permissions.map((permission) => (
            <tr key={permission.id}>
              <th scope="row" className="px-3 py-2 text-left font-normal">
                {permission.label}
              </th>
              {table.roles.map((role) => {
                const allowed = permission.roles.includes(role.id);
                return (
                  <td key={role.id}>
                    <span className={`inline-block rounded-md px-1.5 py-0.5 text-xs font-semibold ${TONES[allowed ? "green" : "gray"]}`}>{allowed ? "да" : "нет"}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Только то, что уже действует в remote-service (auth, sessions, quick-codes, журнал); менять вместе с кодом сервиса. */
const PROTECTION: readonly string[] = [
  "Вход в консоль: после 5 неверных попыток — пауза 15 минут; после 12 часов без работы нужно войти заново.",
  "Пароли инженеров хранятся только в виде хеша Argon2.",
  "Подключение без пароля — по одноразовому пропуску на 2 минуты, не больше 10 пропусков в минуту на инженера.",
  "Код для клиента — 6 цифр, один раз, 15 минут; к его ПК пускают только после «Разрешить».",
  "Незакрытый сеанс закрывается сам через 12 часов.",
  "Журнал действий нельзя изменить или удалить — запрет стоит в самой базе.",
  "Правила и согласие меняет только администратор, каждое изменение попадает в журнал.",
];

/** Вкладка «Права и безопасность»: таблица прав с сервера и действующая защита. */
export function RolesTab() {
  const state = useLoad((api) => api.getPermissions());
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(380px,100%),1fr))] items-start gap-5">
      <Card title={TITLE}>
        <StateView state={state}>{(table) => <RightsTable table={table} />}</StateView>
      </Card>
      <Card title="Действующая защита">
        <ul aria-label="Действующая защита" className="flex list-disc flex-col gap-2 pl-5 text-[13px] leading-relaxed">
          {PROTECTION.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
