ALTER TABLE "access_rules" ADD COLUMN "version" uuid DEFAULT gen_random_uuid() NOT NULL;
