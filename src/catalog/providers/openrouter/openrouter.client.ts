import z from "zod";
import { ProviderError } from "../../../lib/errors.js";
import { modelsConfig } from "../../../config/env.schema.js";
import type { UpsertDataSchema } from "../../../services/catalogSync.service.js";
import type { CatalogModel } from "../../../services/catalog.service.js";
import { mapPrice } from "../../shared/pricing.utils.js";
import { isEligible,getTier, filterModels } from "../../shared/model.mapper.js";


const PAGE_LIMIT = modelsConfig.OPENROUTER_PAGE_LIMIT, REQUEST_TIMEOUT_MS = 15_000, MAX_PAGES = modelsConfig.OPENROUTER_MAX_PAGES,MAX_MODELS=modelsConfig.OPENROUTER_MAX_MODELS;
const baseURL="https://openrouter.ai/api/v1/models";

const OpenRouterModelSchema = z.object({
  id: z.string().min(1),
  context_length: z.number().optional().nullable(),
  architecture: z.object({
    input_modalities: z.array(z.string()).optional().nullable(),
  }).optional().nullable(),
  top_provider: z.object({
    max_completion_tokens: z.number().optional().nullable(),
  }).optional().nullable(),
  supported_parameters: z.array(z.string()).optional().nullable(),
  pricing: z.object({
    prompt: z.string().optional().nullable(),
    completion: z.string().optional().nullable(),
    input_cache_read: z.string().optional().nullable(),
  }).optional().nullable(),
});

export const OpenRouterResponseSchema = z.object({
  data: z.array(OpenRouterModelSchema),
  links: z.object({
    next: z.string().nullable().optional(),
  }).optional(),
});

export type OpenRouterModel = z.infer<typeof OpenRouterModelSchema>;


function validateURL(nxt:string){
  try{
    const url=new URL(nxt,baseURL);
    if(url.origin!=='https://openrouter.ai'||url.pathname!=='/api/v1/models')throw new Error(`Unexpected OpenRouter pagination URL: ${nxt}`);
    return url.toString();
  }catch(e){
    throw new ProviderError("Invalid OpenRouter pagination URL",false);
  }
}

async function  fetchPage(url:string){
  const controller=new AbortController()
  const timeout=setTimeout(()=>{controller.abort()},REQUEST_TIMEOUT_MS);
  let response:Response;
  try{
      response=await fetch(url,
        {headers:{Accept:"application/json"},method:"GET",signal:controller.signal},);
        if(!response.ok){
            throw new ProviderError(response.statusText,false,Infinity,response.status);
        }
        const resp=await response.json();
        const res=OpenRouterResponseSchema.safeParse(resp);
        if(!res.success){
          throw new ProviderError(String(res.error));
        }
        const nxtURL=(res.data.links?.next)?validateURL(res.data.links?.next):null;
        return {
            data:res.data.data,
            next:nxtURL,
        };
    }finally{
    clearTimeout(timeout);
  }
}

export async function fetchOpenRouterData() {
    const visitedUrls = new Set<string>();
    let url:string|null=`${baseURL}?endpoints=/api/v1/chat/completions&limit=${PAGE_LIMIT}`;
    const dataArray:OpenRouterModel[]=[];
    let pageCnt=0;
    while (url !== null) {
      if (pageCnt >= MAX_PAGES) {
        throw new ProviderError(
          "OpenRouter catalog exceeded maximum page count",
          false
        );
      }
      if (visitedUrls.has(url)) {
        throw new ProviderError(
          "OpenRouter pagination loop detected",
          false
        );
      }

      visitedUrls.add(url);

      const { data, next } = await fetchPage(url);

      if (dataArray.length + data.length > MAX_MODELS) {
        throw new ProviderError(
          "OpenRouter catalog exceeded maximum model count",
          false
        );
      }
      dataArray.push(...data);
      url = next??null;
      pageCnt++;
    }
    return dataArray;
}

export async function getMappedOpenRouterCatalog():Promise<UpsertDataSchema>{
  const models = await fetchOpenRouterData();
  const syncedAt = new Date();
  const mappedModels=models.map((model) => {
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
  const filtered = filterModels(mappedModels);

  return {catalog:filtered,
    primaryProvider:"OpenRouter",
    InfProvider:["OpenRouter"]
  };
}