CREATE TYPE "public"."user_kind" AS ENUM('person', 'agent');--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "kind" "user_kind" DEFAULT 'person' NOT NULL;