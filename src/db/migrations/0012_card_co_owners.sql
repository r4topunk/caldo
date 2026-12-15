ALTER TABLE "card" ADD COLUMN "co_owner_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
CREATE INDEX "card_co_owner_ids_idx" ON "card" USING gin ("co_owner_ids");