ALTER TABLE "models" ALTER COLUMN "context_length" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "models" ALTER COLUMN "max_output_tokens" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "pricing_tiers";