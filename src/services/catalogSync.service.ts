import { db } from "../db/client.js";
import { models } from "../db/schema.js";
import { sql,eq } from "drizzle-orm";
import type { CatalogModel } from "./catalog.service.js";
import { ProviderError } from "../lib/errors.js";
import {getMappedOpenRouterCatalog} from '../catalog/providers/openrouter/openrouter.client.js';
import { providerRegistry } from "../providers/registry.js";
const BATCH_SIZE = 100;


const MAX_CATALOG_DROP_PERCENT = 20;

async function validateCatalogSize(newCount: number,provider:keyof typeof providerRegistry){
  const [result]=await db.select({count:sql<number>`count(*)::int`,})
    .from(models)
    .where(eq(models.provider,provider));
  const existingCount = result.count;
  // First synchronization: no historical baseline.
  if (existingCount === 0) return;
  const minimumExpected=Math.floor(existingCount * (1 - MAX_CATALOG_DROP_PERCENT / 100));

  if (newCount < minimumExpected) {
    throw new ProviderError(
      `${provider} catalog size dropped unexpectedly. ` +
      `Existing: ${existingCount}, New: ${newCount}, ` +
      `Minimum expected: ${minimumExpected}`,
    );
  }
}

export async function upsertModels(catalog: CatalogModel[],){
  if (catalog.length === 0)return;
  await db.transaction(async (tx) => {
    for (let i = 0; i <catalog.length; i += BATCH_SIZE) {
      const batch=catalog.slice(i,i+BATCH_SIZE);
      await tx
        .insert(models)
        .values(batch)
        .onConflictDoUpdate({
          target: models.id,
            set: {
              contextLength: sql`excluded.context_length`,
              maxOutputTokens: sql`excluded.max_output_tokens`,
              inputModalities: sql`excluded.input_modalities`,
              supportedParameters: sql`excluded.supported_parameters`,
              priceInput: sql`excluded.price_input`,
              priceOutput: sql`excluded.price_output`,
              priceCacheRead: sql`excluded.price_cache_read`,
              enabled: sql`excluded.enabled`,
              tier: sql`excluded.tier`,
              lastSyncedAt: sql`excluded.last_synced_at`,
            },
        });
    }
  });
}

export async function syncOpenRouterModels(){
  const mapped=await getMappedOpenRouterCatalog();
  await validateCatalogSize(mapped.length,"OpenRouter");
  await upsertModels(mapped);
}