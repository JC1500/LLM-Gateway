import { and, eq, asc } from "drizzle-orm";
import { db } from "../db/client.js";
import { modelProviderOfferings, models, providers, } from "../db/schema.js";
import {z} from 'zod';

export type CatalogModel = {
  id: string;
  primaryProvider: string;
  InfProvider: string;
  upstreamModel: string;
  contextLength: number | null;
  maxOutputTokens: number | null;
  inputModalities: string[];
  supportedParameters: string[];
  priceInput: bigint;
  priceOutput: bigint;
  priceCacheRead: bigint;
  lastSyncedAt: Date | null;
  enabled: boolean;
  tier:string|null;
  priority: number;
};

const CACHE_TTL_MS = 3600_000;

let cachedModels: CatalogModel[] | null = null;
let cacheExpiresAt = 0;
let refreshPromise: Promise<CatalogModel[]> | null = null;
type ModelTier ="cheap"|"smart";

const tierCache = new Map<ModelTier,{ rows: CatalogModel[]; expiresAt: number }>();

export function invalidateCatalogCache(): void {
  cachedModels = null;
  cacheExpiresAt = 0;
  tierCache.clear();
}
async function queryCatalog(tier?: ModelTier): Promise<CatalogModel[]> {
  const conditions = [
    eq(modelProviderOfferings.enabled, true),
    eq(providers.enabled, true),
  ];
  
  if (tier !== undefined) {
    conditions.push(eq(modelProviderOfferings.tier, tier));
  }

  return db
    .select({
      id: models.name,
      primaryProvider: providers.primaryProvider,
      InfProvider: providers.secondaryProvider,
      upstreamModel: modelProviderOfferings.upstreamModel,
      contextLength: modelProviderOfferings.contextLength,
      maxOutputTokens: modelProviderOfferings.maxOutputTokens,
      inputModalities: modelProviderOfferings.inputModalities,
      supportedParameters: modelProviderOfferings.supportedParameters,
      priceInput: modelProviderOfferings.priceInput,
      priceOutput: modelProviderOfferings.priceOutput,
      priceCacheRead: modelProviderOfferings.priceCacheRead,
      lastSyncedAt: modelProviderOfferings.lastSyncedAt,
      enabled: modelProviderOfferings.enabled,
      tier: modelProviderOfferings.tier,
      priority: modelProviderOfferings.priority,
    })
    .from(modelProviderOfferings)
    .innerJoin(models, eq(modelProviderOfferings.modelId, models.name))
    .innerJoin(
      providers,
      eq(modelProviderOfferings.providerId, providers.id),
    )
    .where(and(...conditions))
    .orderBy(
      asc(modelProviderOfferings.priority),
      asc(providers.secondaryProvider),
      asc(modelProviderOfferings.upstreamModel),
    );
  }

export async function getCatalog(): Promise<CatalogModel[]> {
  if (cachedModels && Date.now() < cacheExpiresAt) {
    return cachedModels;
  }
  if (refreshPromise) {
    return refreshPromise;
  }
  invalidateCatalogCache();
  refreshPromise = queryCatalog()
  .then((rows) => {
    cachedModels = rows;
    cacheExpiresAt = Date.now() + CACHE_TTL_MS;
    return rows;
  })
  .finally(() => {
    refreshPromise = null;
  });
  
  return refreshPromise;
}

export async function getModelById(
  id: string,
): Promise<CatalogModel | undefined> {
  const catalog = await getCatalog();
  return catalog.find((model) => model.id === id);
}


const ModelResponse = z.object({
  id: z.string(),
  primaryProvider: z.string(),
  InfProvider:z.string(),
  contextLength: z.number().int().nullable(),
  maxOutputTokens: z.number().int().nullable(),
  priceInput: z.bigint(),
  priceOutput: z.bigint(),
  priceCacheRead: z.bigint(),
});

export async function getModels() {
  const catalog = await getCatalog();
  return catalog.map((data) => {
    const res = ModelResponse.safeParse(data);
    
    if (!res.success) {
      throw new Error(
        `Invalid model data for ID: ${data.id}`,
      );
    }
    
    return {
      ...res.data,
      priceInput: res.data.priceInput.toString(),
      priceOutput: res.data.priceOutput.toString(),
      priceCacheRead: res.data.priceCacheRead.toString(),
    };
  });
}

export async function getModelsByTeir(tier:"cheap"|"smart") {
  const cached = tierCache.get(tier);
  
  if (cached && Date.now()<cached.expiresAt) {
    return cached.rows;
  }
  invalidateCatalogCache();
  const rows=await queryCatalog(tier);
  
  tierCache.set(tier, {
    rows,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
  
  return rows;
}
