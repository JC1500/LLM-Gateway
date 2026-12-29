import { db } from "../db/client.js";
import { modelProviderOfferings, models, providers } from "../db/schema.js";
import { sql, eq, and, inArray } from "drizzle-orm";
import type { CatalogModel } from "./catalog.service.js";
import { DataBaseError, ProviderError } from "../lib/errors.js";
import { providerRegistry } from "../providers/registry.js";
export type UpsertDataSchema={
  catalog:CatalogModel[],
    primaryProvider:keyof typeof providerRegistry,
    InfProvider:string[],
}

const BATCH_SIZE = 100;


const MAX_CATALOG_DROP_PERCENT = 20;

async function validateCatalogSize(newCount: number,provider:keyof typeof providerRegistry){
   const [result] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(modelProviderOfferings)
    .innerJoin(
      providers,
      eq(modelProviderOfferings.providerId, providers.id),
    ).where(
        eq(providers.primaryProvider, provider),
      );

  if (!result) {
    throw new Error("Failed to count existing OpenRouter offerings");
  }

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

export async function upsertModels(data:UpsertDataSchema){
  if (data.catalog.length === 0)return;
  await db.transaction(async (tx) => {
    await tx
      .insert(providers)
      .values(data.InfProvider.map((p)=>({
        primaryProvider:data.primaryProvider,
        secondaryProvider:p
      })
      ))
      .onConflictDoNothing({
        target: [providers.primaryProvider, providers.secondaryProvider],
      });
    
      const providerRows = await tx
      .select({
        id: providers.id,
        secondaryProvider: providers.secondaryProvider,
      })
      .from(providers)
      .where(
        and(
          eq(providers.primaryProvider, data.primaryProvider),
          inArray(providers.secondaryProvider, data.InfProvider),
        ),
      );

    const providerIdByName = new Map(
      providerRows.map(({ secondaryProvider, id }) => [secondaryProvider, id]),
    );

    const offerings = data.catalog.map((model) => {
      const providerId = providerIdByName.get(model.InfProvider);
      if (!providerId) {
        throw new DataBaseError(
          `Provider not found after upsert: ${data.primaryProvider}/${model.InfProvider}`,
        );
      }
      return { model, providerId };
    });
    for (let i = 0; i < offerings.length; i += BATCH_SIZE) {
      const batch = offerings.slice(i, i + BATCH_SIZE);

      await tx
        .insert(models)
        .values(batch.map(({ model }) => ({ name: model.id })))
        .onConflictDoNothing({ target: models.name });

      await tx
        .insert(modelProviderOfferings)
        .values(
          batch.map(({ model, providerId }) => ({
            modelId: model.id,
            providerId:providerId,
            upstreamModel: model.upstreamModel,
            contextLength: model.contextLength,
            maxOutputTokens: model.maxOutputTokens,
            inputModalities: model.inputModalities,
            supportedParameters: model.supportedParameters,
            priceInput: model.priceInput,
            priceOutput: model.priceOutput,
            priceCacheRead: model.priceCacheRead,
            tier: model.tier,
            priority: model.priority,
            enabled: model.enabled,
            lastSyncedAt: model.lastSyncedAt,
          })),
        )
        .onConflictDoUpdate({
          target: [
            modelProviderOfferings.modelId,
            modelProviderOfferings.providerId,
            modelProviderOfferings.upstreamModel,
          ],
          set: {
            contextLength: sql`excluded.context_length`,
            maxOutputTokens: sql`excluded.max_output_tokens`,
            inputModalities: sql`excluded.input_modalities`,
            supportedParameters: sql`excluded.supported_parameters`,
            priceInput: sql`excluded.price_input`,
            priceOutput: sql`excluded.price_output`,
            priceCacheRead: sql`excluded.price_cache_read`,
            tier: sql`excluded.tier`,
            priority: sql`excluded.priority`,
            enabled: sql`excluded.enabled`,
            lastSyncedAt: sql`excluded.last_synced_at`,
          },
        });
    }
  });
}

export async function syncModels(fetchCatalog:()=>Promise<UpsertDataSchema>){
  const mapped=await fetchCatalog();
  await validateCatalogSize(mapped.catalog.length,mapped.primaryProvider);
  await upsertModels(mapped);
}