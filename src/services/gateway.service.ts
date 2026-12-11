import { providerRegistry } from "../providers/registry.js";
import { logger } from "../lib/logger.js";
import type { LLMProvider } from "../providers/types.js";
import type { Chats } from "../schemas/chat.schema.js";
import { resolveModel, resolveCandidates } from "../router/router.js";
import { AppError } from "../lib/errors.js";
import { setCachedResponse, getCachedResponse } from "../cache/responseCache.js";
import { withRetry } from "../resilience/retry.js";
import type { RoutingTargetSchema } from "../router/router.js";
export async function CallModel(request: Chats,apiKeyID:string) {
  if(request.model){
    const routingTarget = await resolveModel(request.model);
    const provider:LLMProvider=providerRegistry[routingTarget.provider as keyof typeof providerRegistry];
    if (!provider) {
      throw new AppError(`Provider not found: ${routingTarget.provider}`,404);
    }
    const data= await getCachedResponse({
        model:request.model,
        apiKeyId:apiKeyID,
        temperature:request.temperature,
        max_tokens:request.maxTokens,
        messages:request.messages,
        provider:routingTarget.provider,
      },
      apiKeyID);
    if(data) return {
      response:data,
      cached:true,
    };
    const resp= await withRetry((signal)=>provider.chat(request,routingTarget.upstreamModel,signal))
    if(resp){
      await setCachedResponse({
        model:request.model,
        apiKeyId:apiKeyID,
        temperature:request.temperature,
        max_tokens:request.maxTokens,
        messages:request.messages,
        provider:routingTarget.provider,
      },
        resp);
    }
    return {
      response:resp,
      cached:false,
    };
  }
  const routingTargets=await resolveCandidates(request.tier);
  if (routingTargets.length === 0) {
    logger.warn(`No models configured for tier: ${request.tier}`);
    throw new AppError(`No models configured for tier: ${request.tier}`, 503);
  }
  const attempts:{candidate:RoutingTargetSchema,reason:string,Cache_HIT?:boolean}[]=[];
  let hadFailure = false;
  const TOTAL_BUDGET_MS = 60_000;
  const deadline = performance.now() + TOTAL_BUDGET_MS;
  let lastError: unknown;
  try{
    for (const candidate of routingTargets) {
      const provider:LLMProvider=providerRegistry[candidate.provider as keyof typeof providerRegistry];
      if (!provider) {
        lastError = new AppError(`Provider not found: ${candidate.provider}`, 404);
        hadFailure = true;
        attempts.push({candidate:candidate,reason:"Provider not found"});
        continue;
      }
      const cacheKey = {
        model: candidate.publicModel,
        apiKeyId: apiKeyID,
        temperature: request.temperature,
        max_tokens: request.maxTokens,
        messages: request.messages,
        provider: candidate.provider,
      };
      const cached = await getCachedResponse(cacheKey, apiKeyID);
      if (cached) {
        attempts.push({candidate:candidate,reason:"Request Succeeded",Cache_HIT:true})
        return { response: cached, cached: true };
      }
      const remainingBudget = deadline - performance.now();
      if (remainingBudget <= 0){
        break;}
      try {
        const response = await withRetry(
          (signal)=>provider.chat(request, candidate.upstreamModel, signal),
          { budgetMs: remainingBudget, });
        attempts.push({candidate:candidate,reason:"Request Succeeded",Cache_HIT:false})
        await setCachedResponse(cacheKey, response);
        return {response,cached:false};
    }catch(error){
        lastError = error;
        hadFailure = true;
        attempts.push({candidate:candidate,reason:error instanceof Error?error.message:String(error)});
      }
    }
  }finally{
    logger.info({"Attempts":attempts})
  }
  if (hadFailure) throw lastError;
  throw new AppError("No provider candidate succeeded within the time budget", 503);
    
}
