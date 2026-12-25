
import {
  pgTable,
  text,
  integer,
  bigint,
  boolean,
  uuid,
  timestamp,
  uniqueIndex,
  check,
  index,
  foreignKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const models = pgTable("models", {
  name: text("name").primaryKey(),
});

// Primary catalog source + secondary inference provider
export const providers = pgTable(
  "providers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    primaryProvider: text("primary_provider").notNull(),
    secondaryProvider: text("secondary_provider").notNull(),
    enabled: boolean("enabled").notNull().default(true),
  },
  (table) => [
    uniqueIndex("providers_pair_unique").on(
      table.primaryProvider,
      table.secondaryProvider,
    ),
  ],
);

export const modelProviderOfferings = pgTable(
  "model_provider_offerings",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    modelId: text("model_id")
      .notNull()
      .references(() => models.name, { onDelete: "restrict" }),

    providerId: uuid("provider_id")
      .notNull()
      .references(() => providers.id, { onDelete: "restrict" }),

    upstreamModel: text("upstream_model").notNull(),
    contextLength: integer("context_length"),
    maxOutputTokens: integer("max_output_tokens"),
    inputModalities: text("input_modalities")
      .array()
      .notNull()
      .default(sql`ARRAY['text']::text[]`),

    supportedParameters: text("supported_parameters")
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),

    priceInput: bigint("price_input", { mode: "bigint" })
      .notNull()
      .default(sql`0`),

    priceOutput: bigint("price_output", { mode: "bigint" })
      .notNull()
      .default(sql`0`),

    priceCacheRead: bigint("price_cache_read", { mode: "bigint" })
      .notNull()
      .default(sql`0`),

    tier: text("tier"),
    priority: integer("priority").notNull().default(100),

    enabled: boolean("enabled").notNull().default(false),

    lastSyncedAt: timestamp("last_synced_at", {
      withTimezone: true,
    }),
  },
  (table) => [
    uniqueIndex("model_provider_offering_unique").on(
      table.modelId,
      table.providerId,
      table.upstreamModel,
    ),

    index("offerings_model_idx").on(table.modelId),

    index("offerings_provider_idx").on(table.providerId),

    index("offerings_tier_idx").on(
      table.tier,
      table.enabled,
      table.priority,
    ),

    check(
      "offerings_tier_check",
      sql`${table.tier} IS NULL OR ${table.tier} IN ('smart', 'cheap')`,
    ),
  ],
);

// API key metadata and permissions
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    keyPrefix: text("key_prefix").notNull(),
    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    rateLimitperMin:integer("rate_limit_per_min").default(10).notNull(),
    revokedAt: timestamp("revoked_at", {
      withTimezone: true,
    }),
    allowedModels: text("allowed_models").array(),
  },
  (table) => [
    index("api_keys_created_at_idx").on(table.createdAt),
  ],
);

// Request usage, cost, latency, and errors
export const requests = pgTable(
  "requests",
  {
    requestId: uuid("request_id")
      .primaryKey()
      .defaultRandom(),

    apiKeyId: uuid("api_key_id").notNull(),
    modelId: text("model_id"),

    provider: text("provider"),

    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),

    costMicroUSD: bigint("cost_micro_usd", {
      mode: "bigint",
    })
      .notNull()
      .default(sql`0`),

    latencyMs: integer("latency_ms").notNull().default(0),
    status: text("status").notNull(),
    errorType: text("error_type"),

    cacheHit: boolean("cache_hit").notNull().default(false),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.apiKeyId],
      foreignColumns: [apiKeys.id],
      name: "requests_api_key_id_fk",
    }).onDelete("restrict"),

    foreignKey({
      columns: [table.modelId],
      foreignColumns: [models.name],
      name: "requests_model_id_fk",
    }).onDelete("restrict"),

    index("requests_api_key_created_at_idx").on(
      table.apiKeyId,
      table.createdAt,
    ),
  ],
);
