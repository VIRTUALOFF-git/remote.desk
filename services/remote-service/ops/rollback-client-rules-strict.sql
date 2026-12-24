-- Откат на выпуск без «Правил по клиентам», строгий вариант: серверы, которым нужен номер заявки,
-- закрываются совсем — спрашивать номер прежний выпуск не умеет.
-- Запускать при остановленном remote-service, до запуска прежнего выпуска; команда — в engine/public/README.md,
-- «Откат выпуска с правилами по клиентам». Повторный запуск безопасен.
UPDATE organizations AS o
SET ask_consent = r.ask_consent,
    consent_mode = (CASE WHEN r.servers_unattended AND NOT r.server_ticket_required THEN 'unattended-servers' ELSE 'always' END)::consent_mode
FROM access_rules AS r
WHERE o.deleted_at IS NULL
  AND r.id = COALESCE(
    (SELECT own.id FROM access_rules AS own WHERE own.organization_id = o.id),
    (SELECT shared.id FROM access_rules AS shared WHERE shared.organization_id IS NULL)
  );
