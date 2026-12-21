CREATE TYPE "public"."session_desk_state" AS ENUM('none', 'queued', 'sent', 'failed', 'own_account', 'legacy');--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_state" "session_desk_state" DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_error" text;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "bill_capped" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_attempt_id" uuid;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_attempt_kind" text;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD CONSTRAINT "remote_sessions_desk_error_length" CHECK (char_length("remote_sessions"."desk_error") <= 300);--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD CONSTRAINT "remote_sessions_queued_attempt" CHECK ("remote_sessions"."desk_state" <> 'queued' OR "remote_sessions"."desk_attempt_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD CONSTRAINT "remote_sessions_desk_attempt_kind_check" CHECK ("remote_sessions"."desk_attempt_kind" IS NULL OR "remote_sessions"."desk_attempt_kind" IN ('session.finished', 'session.create_ticket'));--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD CONSTRAINT "remote_sessions_desk_state_check" CHECK ("remote_sessions"."desk_state" IN ('none', 'queued', 'sent', 'failed', 'own_account', 'legacy'));--> statement-breakpoint
-- Сеансы, закончившиеся до связки с деском: итог в деск не отправлялся и не отправится.
UPDATE "remote_sessions" SET "desk_state" = 'legacy' WHERE "ended_at" IS NOT NULL;
