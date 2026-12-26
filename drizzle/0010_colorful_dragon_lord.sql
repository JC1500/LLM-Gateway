ALTER TABLE "models" RENAME COLUMN "upstream_model" TO "name";--> statement-breakpoint
--> statement-breakpoint
DROP INDEX "models_provider_idx";--> statement-breakpoint
DROP INDEX "models_tier_idx";--> statement-breakpoint
ALTER TABLE "models" DROP CONSTRAINT "models_tier_check";--> statement-breakpoint
ALTER TABLE "requests" DROP CONSTRAINT "requests_model_id_fk";
ALTER TABLE "models" DROP COLUMN "id";--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "provider";--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "context_length";--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "max_output_tokens";--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "input_modalities";--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "supported_parameters";--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "price_input";--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "price_output";--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "price_cache_read";--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "tier";--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "priority";--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "enabled";--> statement-breakpoint
ALTER TABLE "models" DROP COLUMN "last_synced_at";
ALTER TABLE "models" ADD CONSTRAINT "models_pkey" PRIMARY KEY ("name");
--> statement-breakpoint
CREATE TABLE "model_provider_offerings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"model_id" text NOT NULL,
	"provider_id" uuid NOT NULL,
	"upstream_model" text NOT NULL,
	"context_length" integer,
	"max_output_tokens" integer,
	"input_modalities" text[] DEFAULT ARRAY['text']::text[] NOT NULL,
	"supported_parameters" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"price_input" bigint DEFAULT 0 NOT NULL,
	"price_output" bigint DEFAULT 0 NOT NULL,
	"price_cache_read" bigint DEFAULT 0 NOT NULL,
	"tier" text,
	"priority" integer DEFAULT 100 NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"last_synced_at" timestamp with time zone,
	CONSTRAINT "offerings_tier_check" CHECK ("model_provider_offerings"."tier" IS NULL OR "model_provider_offerings"."tier" IN ('smart', 'cheap'))
);
--> statement-breakpoint
CREATE TABLE "providers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"primary_provider" text NOT NULL,
	"secondary_provider" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL
);--> statement-breakpoint
ALTER TABLE "model_provider_offerings" ADD CONSTRAINT "model_provider_offerings_model_id_models_name_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("name") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_provider_offerings" ADD CONSTRAINT "model_provider_offerings_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "model_provider_offering_unique" ON "model_provider_offerings" USING btree ("model_id","provider_id","upstream_model");--> statement-breakpoint
CREATE INDEX "offerings_model_idx" ON "model_provider_offerings" USING btree ("model_id");--> statement-breakpoint
CREATE INDEX "offerings_provider_idx" ON "model_provider_offerings" USING btree ("provider_id");--> statement-breakpoint
CREATE INDEX "offerings_tier_idx" ON "model_provider_offerings" USING btree ("tier","enabled","priority");--> statement-breakpoint
CREATE UNIQUE INDEX "providers_pair_unique" ON "providers" USING btree ("primary_provider","secondary_provider");--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_model_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("name") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint