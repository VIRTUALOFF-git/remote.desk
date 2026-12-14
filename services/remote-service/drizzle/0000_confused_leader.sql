CREATE TYPE "public"."engineer_role" AS ENUM('engineer', 'senior', 'admin');--> statement-breakpoint
CREATE TYPE "public"."consent_mode" AS ENUM('always', 'unattended-servers');--> statement-breakpoint
CREATE TYPE "public"."device_kind" AS ENUM('workstation', 'server');--> statement-breakpoint
CREATE TYPE "public"."device_source" AS ENUM('agent', 'manual');--> statement-breakpoint
CREATE TYPE "public"."organization_source" AS ENUM('own', 'service-desk');--> statement-breakpoint
CREATE TYPE "public"."session_kind" AS ENUM('agent', 'one-time');--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"engineer_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "auth_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "engineers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"login" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "engineer_role" DEFAULT 'engineer' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "engineers_login_unique" UNIQUE("login")
);
--> statement-breakpoint
CREATE TABLE "journal" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"engineer_id" uuid,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ip" text
);
--> statement-breakpoint
CREATE TABLE "device_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "device_groups_org_name_uq" UNIQUE("organization_id","name"),
	CONSTRAINT "device_groups_id_org_uq" UNIQUE("id","organization_id")
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engine_id" text NOT NULL,
	"name" text NOT NULL,
	"user_name" text,
	"os" text,
	"agent_version" text,
	"kind" "device_kind" DEFAULT 'workstation' NOT NULL,
	"organization_id" uuid,
	"group_id" uuid,
	"source" "device_source" DEFAULT 'agent' NOT NULL,
	"external_id" text,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "devices_engine_id_unique" UNIQUE("engine_id"),
	CONSTRAINT "devices_group_needs_org" CHECK ("devices"."group_id" IS NULL OR "devices"."organization_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"source" "organization_source" DEFAULT 'own' NOT NULL,
	"external_id" text,
	"consent_mode" "consent_mode" DEFAULT 'always' NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quick_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code_hash" text NOT NULL,
	"engineer_id" uuid NOT NULL,
	"ticket" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "remote_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"device_id" uuid,
	"engineer_id" uuid NOT NULL,
	"kind" "session_kind" DEFAULT 'agent' NOT NULL,
	"quick_code_id" uuid,
	"ticket" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"bill_minutes" integer,
	"note" text,
	CONSTRAINT "remote_sessions_quick_code_id_unique" UNIQUE("quick_code_id"),
	CONSTRAINT "remote_sessions_bill_minutes_check" CHECK ("remote_sessions"."bill_minutes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_engineer_id_engineers_id_fk" FOREIGN KEY ("engineer_id") REFERENCES "public"."engineers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal" ADD CONSTRAINT "journal_engineer_id_engineers_id_fk" FOREIGN KEY ("engineer_id") REFERENCES "public"."engineers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_groups" ADD CONSTRAINT "device_groups_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_group_same_org_fk" FOREIGN KEY ("group_id","organization_id") REFERENCES "public"."device_groups"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quick_codes" ADD CONSTRAINT "quick_codes_engineer_id_engineers_id_fk" FOREIGN KEY ("engineer_id") REFERENCES "public"."engineers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD CONSTRAINT "remote_sessions_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD CONSTRAINT "remote_sessions_engineer_id_engineers_id_fk" FOREIGN KEY ("engineer_id") REFERENCES "public"."engineers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD CONSTRAINT "remote_sessions_quick_code_id_quick_codes_id_fk" FOREIGN KEY ("quick_code_id") REFERENCES "public"."quick_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_sessions_engineer_idx" ON "auth_sessions" USING btree ("engineer_id");--> statement-breakpoint
CREATE INDEX "journal_at_idx" ON "journal" USING btree ("at");--> statement-breakpoint
CREATE INDEX "devices_organization_idx" ON "devices" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "devices_group_idx" ON "devices" USING btree ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quick_codes_unused_hash_uq" ON "quick_codes" USING btree ("code_hash") WHERE "quick_codes"."used_at" is null;--> statement-breakpoint
CREATE INDEX "quick_codes_engineer_idx" ON "quick_codes" USING btree ("engineer_id");--> statement-breakpoint
CREATE INDEX "remote_sessions_started_idx" ON "remote_sessions" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "remote_sessions_device_idx" ON "remote_sessions" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "remote_sessions_engineer_idx" ON "remote_sessions" USING btree ("engineer_id");