import { ProviderError } from "../../../lib/errors.js";
import { z} from "zod";
import { CatalogModel } from "../../../services/catalog.service.js";
import { mapPrice } from "../../shared/pricing.utils.js";
import { getTier, isEligible, filterModels } from "../../shared/model.mapper.js";
import type { UpsertDataSchema } from '../../../services/catalogSync.service.js';

const base_URL="https://router.huggingface.co/v1/models";


const REQUEST_TIMEOUT_MS=15_000;

const providerSchema=z.object({
    provider:z.string(),
    context_length:z.number().optional().nullable(),
    max_completion_tokens:z.number().optional().nullable(),
    supported_parameters:z.array(z.string()).optional().nullable(),
    pricing:z.object({
        input:z.number().nullable().optional(),
        output:z.number().nullable().optional(),
        input_cache_read:z.number().nullable().optional(),
    }).optional().nullable(),
})

const dataSchema=z.object({
    data:z.array(
        z.object({
            id:z.string(),
            architecture:z.object({
                input_modalities:z.array(z.string()).optional().nullable(),
            }).optional().nullable(),
        providers:z.array(providerSchema).optional().nullable(),
    }))
})

async function fetchData(){
    const controller=new AbortController();
    const timeout=setTimeout(()=>{controller.abort()},REQUEST_TIMEOUT_MS);
    try{
        const response = await fetch(
            base_URL,{
                headers:{
                    Accept:"application/json",
                },
                signal:controller.signal,
            },
        );
        const data=await response.json();
        const res=dataSchema.safeParse(data);
        if(!res.success){
            throw new ProviderError(`Failed to parse HuggingFace Response`);
        }
        return res.data.data;
    }finally{
        clearTimeout(timeout);
    }
}

export async function getMappedHuggingFaceCatalog():Promise<UpsertDataSchema>{
    const fetched=await fetchData();
    const syncedAt=new Date();
    const mappedModels:CatalogModel[]=[];
    const seen=new Set<string>;
    for(const m of fetched){
        if(m.providers){
            for(const prov of m.providers){
                seen.add(prov.provider);
                const model:CatalogModel={
                    id:m.id,
                    primaryProvider:"HuggingFace",
                    InfProvider:prov.provider,
                    upstreamModel:m.id,
                    contextLength:prov.context_length??null,
                    maxOutputTokens:prov.max_completion_tokens??null,
                    inputModalities:m.architecture?.input_modalities??[],
                    supportedParameters:prov.supported_parameters??[],
                    priceInput:prov.pricing?.input == null? 0n: mapPrice(String(prov.pricing.input)) ?? 0n,
                    priceOutput:(prov.pricing?.output == null? 0n: mapPrice(String(prov.pricing.output))) ?? 0n,
                    priceCacheRead:(prov.pricing?.input_cache_read == null? 0n: mapPrice(String(prov.pricing.input_cache_read))) ?? 0n,
                    lastSyncedAt:syncedAt,
                    priority:100,
                    enabled:false,
                    tier:null,
                }
                model.enabled=isEligible(model);
                model.tier=getTier(model);
                mappedModels.push(model);
            }
        }
    }
    const filtered = filterModels(mappedModels);
    return {
        catalog:filtered,
        primaryProvider:"HuggingFace",
        InfProvider:[...seen],
    };
}