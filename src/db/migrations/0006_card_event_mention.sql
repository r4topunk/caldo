CREATE TABLE "card_event_mention" (
	"organization_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "card_event_mention_event_id_user_id_pk" PRIMARY KEY("event_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "card_event_mention" ADD CONSTRAINT "card_event_mention_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_event_mention" ADD CONSTRAINT "card_event_mention_event_id_card_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."card_event"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_event_mention" ADD CONSTRAINT "card_event_mention_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "card_event_mention_user_idx" ON "card_event_mention" USING btree ("user_id");