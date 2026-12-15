CREATE TYPE "public"."objective_event_type" AS ENUM('created', 'field_changed', 'closed');--> statement-breakpoint
CREATE TYPE "public"."objective_outcome" AS ENUM('met', 'partial', 'missed', 'dropped');--> statement-breakpoint
CREATE TYPE "public"."objective_status" AS ENUM('active', 'closed');--> statement-breakpoint
CREATE TABLE "objective" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"measure" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"status" "objective_status" DEFAULT 'active' NOT NULL,
	"outcome" "objective_outcome",
	"close_note" text,
	"close_link" text,
	"closed_at" timestamp with time zone,
	"closed_by_id" uuid,
	"created_by_id" uuid NOT NULL,
	"created_via" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "objective_project_number_unique" UNIQUE("project_id","number"),
	CONSTRAINT "objective_title_length" CHECK (char_length("objective"."title") between 3 and 120),
	CONSTRAINT "objective_period_order" CHECK ("objective"."period_end" >= "objective"."period_start")
);
--> statement-breakpoint
CREATE TABLE "objective_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"objective_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"client" text NOT NULL,
	"type" "objective_event_type" NOT NULL,
	"data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "card" ADD COLUMN "objective_id" uuid;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "objective_seq" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "objective" ADD CONSTRAINT "objective_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective" ADD CONSTRAINT "objective_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective" ADD CONSTRAINT "objective_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective" ADD CONSTRAINT "objective_closed_by_id_user_id_fk" FOREIGN KEY ("closed_by_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective" ADD CONSTRAINT "objective_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective_event" ADD CONSTRAINT "objective_event_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective_event" ADD CONSTRAINT "objective_event_objective_id_objective_id_fk" FOREIGN KEY ("objective_id") REFERENCES "public"."objective"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective_event" ADD CONSTRAINT "objective_event_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "objective_org_project_status_idx" ON "objective" USING btree ("organization_id","project_id","status");--> statement-breakpoint
CREATE INDEX "objective_event_objective_created_idx" ON "objective_event" USING btree ("objective_id","created_at");--> statement-breakpoint
ALTER TABLE "card" ADD CONSTRAINT "card_objective_id_objective_id_fk" FOREIGN KEY ("objective_id") REFERENCES "public"."objective"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "card_objective_idx" ON "card" USING btree ("objective_id");