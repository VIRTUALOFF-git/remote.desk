import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import { connectTargetUrl, type ConnectLink, readConnectLink } from "../domain/connectLink";
import { PageTitle } from "../layout/PageTitle";
import { Card } from "../ui/Card";
import { StateView } from "../ui/StateView";

const TITLE = "Подключение из Service Desk";

/** Из кнопки «Подключиться» в деске: /connect/<id ПК в Remote>[?ticket=N] → окно сеанса этого ПК. */
export function ConnectFromDeskPage() {
  const { serviceId = "" } = useParams();
  const [params] = useSearchParams();
  const link = readConnectLink(serviceId, params.get("ticket"));
  return (
    <>
      <PageTitle title={TITLE} subtitle="Открываем окно сеанса компьютера из карточки оборудования или заявки." />
      {link ? <Resolve link={link} /> : <NotFound />}
    </>
  );
}

function Resolve({ link }: { link: ConnectLink }) {
  const state = useLoad((api) => api.findDeviceById(link.deviceId), [link.deviceId]);
  return (
    <StateView state={state}>{(engineId) => (engineId ? <Navigate replace to={connectTargetUrl(engineId, link.ticket)} /> : <NotFound />)}</StateView>
  );
}

function NotFound() {
  return (
    <Card>
      <p role="alert" className="rounded-control bg-red-50 px-3 py-2.5 text-sm text-red-800">
        Компьютер не найден в Remote
      </p>
      <p className="text-[13px] text-ink-muted">Возможно, его удалили или он ещё не появился. Найдите его в списке компьютеров.</p>
      <Link to="/devices" className="self-start text-sm font-semibold text-brand-darker hover:underline">
        Все компьютеры
      </Link>
    </Card>
  );
}
