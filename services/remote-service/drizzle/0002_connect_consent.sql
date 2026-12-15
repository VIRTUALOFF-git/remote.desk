CREATE TABLE "direct_passes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pass_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"engineer_id" uuid NOT NULL,
	"consent_required" boolean DEFAULT false NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"consent_result" text,
	"decided_at" timestamp with time zone,
	CONSTRAINT "direct_passes_consent_result_check" CHECK ("direct_passes"."consent_result" IS NULL OR "direct_passes"."consent_result" IN ('allowed', 'denied', 'timeout', 'unsupported', 'cancelled', 'unused', 'unknown'))
);
--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "consent_override" text DEFAULT 'inherit' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "ask_consent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "direct_passes" ADD CONSTRAINT "direct_passes_session_id_remote_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."remote_sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "direct_passes" ADD CONSTRAINT "direct_passes_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "direct_passes" ADD CONSTRAINT "direct_passes_engineer_id_engineers_id_fk" FOREIGN KEY ("engineer_id") REFERENCES "public"."engineers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "direct_passes_pending_idx" ON "direct_passes" USING btree ("issued_at") WHERE "direct_passes"."consent_required" AND "direct_passes"."consent_result" IS NULL;--> statement-breakpoint
CREATE INDEX "direct_passes_session_idx" ON "direct_passes" USING btree ("session_id");--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_consent_override_check" CHECK ("devices"."consent_override" IN ('ask', 'skip', 'inherit'));