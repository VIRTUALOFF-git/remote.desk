CREATE TABLE "cmdb_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"card_no" integer,
	"serial_number" text,
	"model" text,
	"type_name" text,
	"contact_name" text,
	"synced_at" timestamp with time zone NOT NULL,
	CONSTRAINT "cmdb_items_card_no_positive" CHECK ("cmdb_items"."card_no" IS NULL OR "cmdb_items"."card_no" > 0)
);
--> statement-breakpoint
CREATE TABLE "desk_cmdb_requests" (
	"request_id" uuid PRIMARY KEY NOT NULL,
	"device_id" uuid NOT NULL,
	"cmdb_item_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "cmdb_item_id" uuid;--> statement-breakpoint
CREATE INDEX "cmdb_items_company_idx" ON "cmdb_items" USING btree ("company_id");--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_cmdb_item_id_cmdb_items_id_fk" FOREIGN KEY ("cmdb_item_id") REFERENCES "public"."cmdb_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "devices_cmdb_item_uq" ON "devices" USING btree ("cmdb_item_id") WHERE "devices"."cmdb_item_id" IS NOT NULL;