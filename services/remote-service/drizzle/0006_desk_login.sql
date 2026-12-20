CREATE TYPE "public"."engineer_source" AS ENUM('own', 'service-desk');--> statement-breakpoint
CREATE TABLE "desk_tickets_used" (
	"jti" text PRIMARY KEY NOT NULL,
	"used_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "engineers" ALTER COLUMN "password_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "engineers" ADD COLUMN "source" "engineer_source" DEFAULT 'own' NOT NULL;--> statement-breakpoint
ALTER TABLE "engineers" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "engineers" ADD COLUMN "email" text;--> statement-breakpoint
CREATE UNIQUE INDEX "engineers_desk_external_uq" ON "engineers" USING btree ("external_id") WHERE "engineers"."source" = 'service-desk';--> statement-breakpoint
ALTER TABLE "engineers" ADD CONSTRAINT "engineers_password_source" CHECK ("engineers"."password_hash" IS NOT NULL OR "engineers"."source" = 'service-desk');