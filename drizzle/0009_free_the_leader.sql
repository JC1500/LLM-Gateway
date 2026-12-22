ALTER TABLE "models" DROP CONSTRAINT "models_tier_check";--> statement-breakpoint
DROP INDEX "api_keys_created_at_idx";--> statement-breakpoint
DROP INDEX "models_provider_idx";--> statement-breakpoint
DROP INDEX "models_tier_idx";--> statement-breakpoint
DROP INDEX "requests_api_key_created_at_idx";--> statement-breakpoint
ALTER TABLE "models" ALTER COLUMN "input_modalities" SET DEFAULT ARRAY['text']::text[];--> statement-breakpoint
ALTER TABLE "models" ALTER COLUMN "supported_parameters" SET DEFAULT ARRAY[]::text[];--> statement-breakpoint
ALTER TABLE "models" ALTER COLUMN "price_input" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "models" ALTER COLUMN "price_output" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "models" ALTER COLUMN "price_cache_read" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "requests" ALTER COLUMN "cost_micro_usd" SET DEFAULT 0;--> statement-breakpoint
CREATE INDEX "api_keys_created_at_idx" ON "api_keys" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "models_provider_idx" ON "models" USING btree ("provider");--> statement-breakpoint
CREATE INDEX "models_tier_idx" ON "models" USING btree ("tier","enabled","priority");--> statement-breakpoint
CREATE INDEX "requests_api_key_created_at_idx" ON "requests" USING btree ("api_key_id","created_at");--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "models_tier_check" CHECK ("models"."tier" IN ('smart', 'cheap'));
ALTER TABLE "models" ALTER COLUMN "context_length" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "models" ALTER COLUMN "max_output_tokens" DROP NOT NULL;--> statement-breakpoint