ALTER TABLE "models" RENAME COLUMN "teir" TO "tier";--> statement-breakpoint
ALTER TABLE "models" DROP CONSTRAINT "models_tier_check";--> statement-breakpoint
DROP INDEX "models_tier_idx";--> statement-breakpoint
CREATE INDEX "models_tier_idx" ON "models" USING btree ("tier","enabled","priority");--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "models_tier_check" CHECK ("models"."tier" IN ('smart', 'cheap'));