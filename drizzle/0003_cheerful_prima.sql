ALTER TABLE "models" ADD COLUMN "teir" text;--> statement-breakpoint
ALTER TABLE "models" ADD COLUMN "priority" integer DEFAULT 100 NOT NULL;--> statement-breakpoint
CREATE INDEX "models_tier_idx" ON "models" USING btree ("teir","enabled","priority");--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "models_tier_check" CHECK ("models"."teir" IN ('smart', 'cheap'));