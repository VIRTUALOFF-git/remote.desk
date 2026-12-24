-- Откат на выпуск без «Правил по клиентам»: действующие правила — в прежние столбцы клиента.
-- Серверы, которым нужен номер заявки, прежний выпуск откроет БЕЗ номера.
-- Запускать при остановленном remote-service, до запуска прежнего выпуска; команда — в engine/public/README.md,
-- «Откат выпуска с правилами по клиентам». Повторный запуск безопасен.
UPDATE organizations AS o
SET ask_consent = r.ask_consent,
    consent_mode = (CASE WHEN r.servers_unattended THEN 'unattended-servers' ELSE 'always' END)::consent_mode
FROM access_rules AS r
WHERE o.deleted_at IS NULL
  AND r.id = COALESCE(
    (SELECT own.id FROM access_rules AS own WHERE own.organization_id = o.id),
    (SELECT shared.id FROM access_rules AS shared WHERE shared.organization_id IS NULL)
  );
