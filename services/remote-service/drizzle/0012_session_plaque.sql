CREATE TABLE "session_interrupts" (
	"id" text PRIMARY KEY NOT NULL,
	"engine_id" text NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "file_ban_supported" boolean;--> statement-breakpoint
ALTER TABLE "access_rules" ADD COLUMN "files_allowed" boolean DEFAULT true NOT NULL;