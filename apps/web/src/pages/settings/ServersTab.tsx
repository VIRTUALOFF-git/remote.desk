import { useState } from "react";
import { useLoad } from "../../api/ApiContext";
import type { ServerStatus } from "../../api/types";
import { whenLabel } from "../../domain/sessions";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { StateView } from "../../ui/StateView";

const ENGINE = {
  ok: { tone: "green", text: "Работает" },
  down: { tone: "red", text: "Не отвечает" },
  "not-configured": { tone: "gray", text: "Не настроен" },
} as const satisfies Record<ServerStatus["engine"], { tone: string; text: string }>;

/** Вкладка «Серверы»: отвечает ли сервер соединения и сколько ПК в сети. */
export function ServersTab() {
  const [version, setVersion] = useState(0);
  const state = useLoad((api) => api.getServerStatus(), [version]);
  return (
    <Card title="Сервер соединения" action={<Button onClick={() => setVersion((v) => v + 1)}>Проверить ещё раз</Button>}>
      <StateView state={state}>
        {(status) => (
          <div className="flex flex-col gap-2 text-sm">
            <div>
              <Badge tone={ENGINE[status.engine].tone} dot>
                {ENGINE[status.engine].text}
              </Badge>
            </div>
            <p>{`ПК в сети: ${status.devicesOnline} из ${status.devicesTotal}`}</p>
            <p className="text-xs text-ink-muted">Проверено: {whenLabel(status.checkedAt)}</p>
          </div>
        )}
      </StateView>
    </Card>
  );
}
