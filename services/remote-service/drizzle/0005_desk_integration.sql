CREATE TABLE "desk_outbox" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"acked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "integration_state" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"enabled_at" timestamp with time zone,
	"last_exchange_at" timestamp with time zone,
	"last_error" text,
	CONSTRAINT "integration_state_single_row" CHECK ("integration_state"."id" = 1)
);
--> statement-breakpoint
CREATE INDEX "desk_outbox_pending_idx" ON "desk_outbox" USING btree ("id") WHERE "desk_outbox"."acked_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "organizations_desk_external_uq" ON "organizations" USING btree ("external_id") WHERE "organizations"."source" = 'service-desk';
--> statement-breakpoint
INSERT INTO "integration_state" ("id") VALUES (1) ON CONFLICT DO NOTHING;
