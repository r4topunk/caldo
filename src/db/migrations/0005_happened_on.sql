ALTER TABLE "card_event" ADD COLUMN "happened_on" date;--> statement-breakpoint
-- Existing events happened on the day they were recorded, in their organization's timezone.
UPDATE "card_event" SET "happened_on" = ("card_event"."created_at" AT TIME ZONE "organization"."timezone")::date
FROM "organization"
WHERE "organization"."id" = "card_event"."organization_id" AND "card_event"."happened_on" IS NULL;
