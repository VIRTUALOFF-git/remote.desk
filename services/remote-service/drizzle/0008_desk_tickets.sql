CREATE TYPE "public"."session_desk_state" AS ENUM('none', 'queued', 'sent', 'failed', 'own_account', 'legacy');--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_state" "session_desk_state" DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_error" text;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "bill_capped" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_attempt_id" uuid;--> statement-breakpoint
-- Сеансы, закончившиеся до связки с деском: итог в деск не отправлялся и не отправится.
UPDATE "remote_sessions" SET "desk_state" = 'legacy' WHERE "ended_at" IS NOT NULL;
