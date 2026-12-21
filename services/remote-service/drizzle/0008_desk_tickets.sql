CREATE TYPE "public"."session_desk_state" AS ENUM('none', 'queued', 'sent', 'failed', 'own_account');--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_state" "session_desk_state" DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_error" text;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "bill_capped" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_attempt_id" uuid;