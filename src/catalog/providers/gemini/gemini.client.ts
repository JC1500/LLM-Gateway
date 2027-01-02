import { z } from "zod";
import { env } from "../../../config/env.schema.js";
import { ProviderError } from "../../../lib/errors.js";
import type { UpsertDataSchema } from "../../../services/catalogSync.service.js";
import type { CatalogModel } from "../../../services/catalog.service.js";
import { filterModels, getTier, isEligible } from "../../shared/model.mapper.js";

const BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const PAGE_SIZE = 1000;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_PAGES = 100;
const MAX_MODELS = 10_000;

const GeminiModelSchema = z.object({
  name: z.string().min(1),
  inputTokenLimit: z.number().optional().nullable(),
  outputTokenLimit: z.number().optional().nullable(),
  supportedGenerationMethods: z.array(z.string()).optional().nullable(),
});

const GeminiModelsResponseSchema = z.object({
  models: z.array(GeminiModelSchema),
  nextPageToken: z.string().optional().nullable(),
});

type GeminiModel = z.infer<typeof GeminiModelSchema>;

async function fetchPage(pageToken?: string): Promise<{
  models: GeminiModel[];
  nextPageToken: string | null;
}> {
  const url = new URL(BASE_URL);
  url.searchParams.set("pageSize", String(PAGE_SIZE));
  if (pageToken) {
    url.searchParams.set("pageToken", pageToken);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "x-goog-api-key": env.GEMINI_API_KEY,
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new ProviderError(response.statusText, false, Infinity, response.status);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new ProviderError("Failed to parse Gemini models response");
    }

    const parsed = GeminiModelsResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new ProviderError("Failed to parse Gemini models response");
    }

    return {
      models: parsed.data.models,
      nextPageToken: parsed.data.nextPageToken ?? null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchGeminiData(): Promise<GeminiModel[]> {
  const models: GeminiModel[] = [];
  const visitedTokens = new Set<string>();
  let pageToken: string | undefined;
  let pageCount = 0;

  do {
    if (pageCount >= MAX_PAGES) {
      throw new ProviderError("Gemini catalog exceeded maximum page count", false);
    }
    if (pageToken && visitedTokens.has(pageToken)) {
      throw new ProviderError("Gemini pagination loop detected", false);
    }
    if (pageToken) {
      visitedTokens.add(pageToken);
    }

    const page = await fetchPage(pageToken);
    if (models.length + page.models.length > MAX_MODELS) {
      throw new ProviderError("Gemini catalog exceeded maximum model count", false);
    }
    models.push(...page.models);
    pageToken = page.nextPageToken ?? undefined;
    pageCount++;
  } while (pageToken);

  return models;
}

export async function getMappedGeminiCatalog(): Promise<UpsertDataSchema> {
  const fetched = await fetchGeminiData();
  const syncedAt = new Date();
  const mappedModels: CatalogModel[] = fetched
    .filter((model) => model.supportedGenerationMethods?.includes("generateContent"))
    .map((model) => {
      const id = model.name.replace(/^models\//, "");
      const mapped: CatalogModel = {
        id,
        primaryProvider: "Gemini",
        InfProvider: "Gemini",
        upstreamModel: id,
        contextLength: model.inputTokenLimit ?? null,
        maxOutputTokens: model.outputTokenLimit ?? null,
        inputModalities: ["text"],
        supportedParameters: [],
        priceInput: -1n,
        priceOutput: -1n,
        priceCacheRead: -1n,
        lastSyncedAt: syncedAt,
        enabled: false,
        tier: null,
        priority: 100,
      };
      mapped.enabled = isEligible(mapped);
      mapped.tier = getTier(mapped);
      return mapped;
    });

  return {
    catalog: filterModels(mappedModels),
    primaryProvider: "Gemini",
    InfProvider: ["Gemini"],
  };
}