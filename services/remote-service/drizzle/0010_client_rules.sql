CREATE TABLE "access_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid,
	"ask_consent" boolean NOT NULL,
	"servers_unattended" boolean NOT NULL,
	"server_ticket_required" boolean NOT NULL,
	"work_hours" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "outside_hours" boolean;--> statement-breakpoint
ALTER TABLE "access_rules" ADD CONSTRAINT "access_rules_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_rules" ADD CONSTRAINT "access_rules_updated_by_engineers_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."engineers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "access_rules_organization_uq" ON "access_rules" USING btree ("organization_id") WHERE "access_rules"."organization_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "access_rules_default_uq" ON "access_rules" USING btree (("organization_id" IS NULL)) WHERE "access_rules"."organization_id" IS NULL;--> statement-breakpoint
-- Общие правила «По умолчанию»: без вопроса пользователю, серверы закрыты, рабочие часы Пн–Пт 08:00–20:00 (Москва).
INSERT INTO "access_rules" ("ask_consent", "servers_unattended", "server_ticket_required", "work_hours")
VALUES (false, false, false, '{"days":[1,2,3,4,5],"from":"08:00","to":"20:00"}');
--> statement-breakpoint
-- Свои правила — только неудалённым клиентам, у которых прежние настройки отличались от общих. Поведение не меняется.
INSERT INTO "access_rules" ("organization_id", "ask_consent", "servers_unattended", "server_ticket_required", "work_hours")
SELECT "id", "ask_consent", "consent_mode" = 'unattended-servers', false, '{"days":[1,2,3,4,5],"from":"08:00","to":"20:00"}'
FROM "organizations"
WHERE "deleted_at" IS NULL AND ("ask_consent" OR "consent_mode" = 'unattended-servers');
