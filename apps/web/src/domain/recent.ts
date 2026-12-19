import type { Device } from "./devices";
import type { SessionRecord } from "./sessions";

/** Компьютеры из последних сеансов — свежие первыми, каждый один раз; удалённые из списка пропускаем. */
export function recentDevices(sessions: readonly SessionRecord[], devices: readonly Device[], limit = 3): Device[] {
  // В журнале у сеанса есть имя ПК и клиент, без ID: одинаковые имена у разных клиентов различаем по клиенту.
  const key = (name: string, org: string) => `${org} · ${name}`;
  const byName = new Map(devices.map((device) => [key(device.name, device.org), device]));
  const seen = new Set<string>();
  const result: Device[] = [];
  for (const session of [...sessions].sort((a, b) => b.startedAt - a.startedAt)) {
    const device = byName.get(key(session.device, session.org));
    if (!device || seen.has(device.id)) continue;
    seen.add(device.id);
    result.push(device);
    if (result.length >= limit) break;
  }
  return result;
}
