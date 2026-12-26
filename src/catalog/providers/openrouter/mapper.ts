
import type { OpenRouterModel } from "./openrouter.client.js";
import {toMicroDollarsPerMillion,validPrice,isAlias} from "../../shared/pricing.utils.js";
import type { CatalogModel } from "../../../services/catalog.service.js";

export function filterOpenRouterModels(
  models: OpenRouterModel[],
): OpenRouterModel[] {
  const seen = new Set<string>();
  return models.filter((model) => {
    if (isAlias(model.id)) return false;
    if (seen.has(model.id)) return false;
    seen.add(model.id);
    return true;
  });
}

function mapPrice(value: string | null | undefined): bigint | null {
  if (!validPrice(value)) return null;
  try {
    return toMicroDollarsPerMillion(value);
  } catch {
    return null; //a price with precision below database's supported precision also becomes null. This avoids failing the entire catalog because of one problematic price.
  }
}

function isEligible(model: CatalogModel): boolean {
  return (
    model.contextLength !== null &&
    model.contextLength > 0 &&
    model.inputModalities.length > 0 &&
    model.priceInput !== null &&
    model.priceOutput !== null
  );
}

function getTier(model: CatalogModel,):"cheap"|"smart"|null {
  if (!isEligible(model)) return null;
  return model.priceInput === 0n && model.priceOutput === 0n ? "cheap":"smart";
}


export function mapOpenRouterModels(
  models: OpenRouterModel[],
): CatalogModel[] {
  const syncedAt = new Date();
  return models.map((model) => {
    const mapped: CatalogModel = {
      id:model.id,
      primaryProvider: "OpenRouter",
      InfProvider:"OpenRouter",
      upstreamModel: model.id,
      contextLength: model.context_length ?? null,
      maxOutputTokens: model.top_provider?.max_completion_tokens ?? null,
      inputModalities: model.architecture?.input_modalities ?? [],
      supportedParameters: model.supported_parameters ?? [],
      priceInput: mapPrice(model.pricing?.prompt)??0n,
      priceOutput: mapPrice(model.pricing?.completion)??0n,
      priceCacheRead: mapPrice(model.pricing?.input_cache_read)??0n,
      lastSyncedAt: syncedAt,
      enabled: false,
      tier: null,
      priority:100,
    };
    mapped.enabled = isEligible(mapped);
    mapped.tier = getTier(mapped);
    return mapped;
  });
}
