ALTER TABLE "direct_passes" ALTER COLUMN "device_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "direct_passes" ADD COLUMN "engine_id" text;--> statement-breakpoint
ALTER TABLE "quick_codes" ADD COLUMN "engine_id" text;--> statement-breakpoint
ALTER TABLE "quick_codes" ADD COLUMN "hostname" text;--> statement-breakpoint
ALTER TABLE "direct_passes" ADD CONSTRAINT "direct_passes_target_check" CHECK ("direct_passes"."device_id" IS NOT NULL OR "direct_passes"."engine_id" IS NOT NULL);