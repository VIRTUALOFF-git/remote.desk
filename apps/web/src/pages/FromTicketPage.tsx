import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import type { TicketClient } from "../api/types";
import { ticketSessionUrl } from "../domain/connect";
import { deviceAction, type Device } from "../domain/devices";
import { readTicketLink, type TicketLink } from "../domain/fromTicket";
import { PageTitle } from "../layout/PageTitle";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { StateView } from "../ui/StateView";
import { NEEDS_SERVICE } from "./common";

const SUBTITLE = "Подключение привязано к заявке: после сеанса время и комментарий уйдут в неё сами.";

/** Страница из кнопки «Подключиться» в заявке Service Desk: компьютеры клиента заявки. */
export function FromTicketPage() {
  const [params] = useSearchParams();
  const link = readTicketLink(params);
  return (
    <>
      <PageTitle title="Подключение по заявке" subtitle={SUBTITLE} />
      {link ? <TicketClientView link={link} /> : <BadLink />}
    </>
  );
}

function BadLink() {
  return (
    <Card>
      <p role="alert" className="rounded-control bg-red-50 px-3 py-2.5 text-sm text-red-800">
        Ссылка из заявки повреждена — откройте её из Service Desk ещё раз.
      </p>
      <Link to="/devices" className="self-start text-sm font-semibold text-brand-darker hover:underline">
        Все компьютеры
      </Link>
    </Card>
  );
}

function TicketClientView({ link }: { link: TicketLink }) {
  if (link.company === null) return <NoClientCard ticket={link.ticket} />;
  return <KnownClientView ticket={link.ticket} company={link.company} />;
}

/** У заявки нет клиента: номер заявки и все компьютеры — подключение всё равно привязано к заявке. */
function NoClientCard({ ticket }: { ticket: number }) {
  const title = `Заявка №${ticket}`;
  return (
    <Card title={title} label={title}>
      <p className="text-[13px] text-ink-muted">У заявки нет клиента — выберите компьютер из всех.</p>
      <AllDevices ticket={ticket} />
    </Card>
  );
}

function KnownClientView({ ticket, company }: { ticket: number; company: string }) {
  const state = useLoad((api) => api.getTicketClient(company), [company]);
  return <StateView state={state}>{(client) => <ClientCard link={{ ticket, company }} client={client} />}</StateView>;
}

function ClientCard({ link, client }: { link: TicketLink; client: TicketClient }) {
  const [showAll, setShowAll] = useState(false);
  if (!client.organization) {
    return (
      <Card title={`Заявка №${link.ticket}`} label={`Заявка №${link.ticket}`}>
        <p className="text-sm">Клиент заявки ещё не появился в Remote</p>
        <p className="text-[13px] text-ink-muted">Он придёт из Service Desk при следующем обмене. Пока можно выбрать компьютер из всех — подключение всё равно будет привязано к заявке.</p>
        {showAll ? (
          <AllDevices ticket={link.ticket} />
        ) : (
          <button type="button" onClick={() => setShowAll(true)} className="self-start text-sm font-semibold text-brand-darker hover:underline">
            Показать все компьютеры
          </button>
        )}
      </Card>
    );
  }
  const title = `Заявка №${link.ticket} · ${client.organization.name}`;
  return (
    <Card title={title} label={title}>
      <TicketDevices devices={client.devices} ticket={link.ticket} />
    </Card>
  );
}

function AllDevices({ ticket }: { ticket: number }) {
  const state = useLoad((api) => api.listDevices());
  return <StateView state={state}>{(devices) => <TicketDevices devices={devices} ticket={ticket} />}</StateView>;
}

function TicketDevices({ devices, ticket }: { devices: readonly Device[]; ticket: number }) {
  const navigate = useNavigate();
  if (devices.length === 0) return <p className="text-[13px] text-ink-muted">У клиента пока нет компьютеров в Remote.</p>;
  return (
    <ul className="flex flex-col divide-y divide-line-soft">
      {devices.map((device) => {
        const offline = deviceAction(device) === "wake";
        return (
          <li key={device.id} className="flex items-center gap-2.5 py-2 text-[13px]">
            <span className={`h-2 w-2 flex-none rounded-full ${device.online ? "bg-emerald-500" : "bg-gray-300"}`} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <b className="font-semibold">{device.name}</b>
              <span className="block truncate text-xs text-ink-muted">
                {device.org} · {device.user} · {device.online ? "в сети" : "не в сети"}
              </span>
            </span>
            <Button
              variant="primary"
              className="min-h-[30px] px-2.5 text-xs"
              disabled={offline}
              title={offline ? NEEDS_SERVICE : undefined}
              aria-label={`Подключиться: ${device.name}`}
              onClick={() => navigate(ticketSessionUrl(device.id, ticket))}
            >
              Подключиться
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
