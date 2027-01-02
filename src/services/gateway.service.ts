import { providerRegistry } from "../providers/registry.js";
import { logger } from "../lib/logger.js";
import type { LLMProvider } from "../providers/types.js";
import type { ChatChunk, Chats } from "../schemas/chat.schema.js";
import { resolveModel, resolveCandidates,RoutingTargetSchema } from "../router/router.js";
import { AppError } from "../lib/errors.js";
import { setCachedResponse, getCachedResponse } from "../cache/responseCache.js";
import { withRetry,withStreamRetry } from "../resilience/retry.js";
import {sendHeartbeat} from '../lib/stream.js';
import { Request, Response } from "express";


export async function stream(req:Request,res:Response){
  let heartbeat:NodeJS.Timeout|undefined=undefined;
  let sentHeaders=false;
  const controller=new AbortController();
  const abortOnDisconnect = () => {
  if (!res.writableEnded) controller.abort();
  };
  res.on("close", abortOnDisconnect);
  try{
    if(req.body.model){
    const routingTarget = await resolveModel(req.body.model);
    const provider:LLMProvider=providerRegistry[routingTarget.provider as keyof typeof providerRegistry];
    if (!provider) {
      throw new AppError(`Provider not found: ${routingTarget.provider}`,404);
    }
    if(routingTarget.provider!=routingTarget.InfProvider){
      if(!req.body.infprovider)req.body.infprovider=routingTarget.InfProvider;
    }else req.body.infprovider="";
      for await (const data of withStreamRetry((signal)=>provider.chatStream(req.body,routingTarget.upstreamModel,signal),{signal:controller.signal,})){
        if (res.destroyed) break;
        if(!sentHeaders){
          res.setHeader("Content-Type","text/event-stream");
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Connection', 'keep-alive');
          res.flushHeaders();
          heartbeat=setInterval(() => {
            sendHeartbeat(res);
            }, 15000);
          sentHeaders=true;
        }
        res.write(`data: ${JSON.stringify(data)}\n\n`);
      }
      if (!res.destroyed && !res.writableEnded) {
          res.write("data: [DONE]\n\n");
          res.end();
      }
      logger.info({
        model:req.body.model,
        apikeyID:req.apiKeyId,
      })
      return;
    }
    const routingTargets=await resolveCandidates(req.body.tier);
    if (routingTargets.length === 0) {
      logger.warn(`No models configured for tier: ${req.body.tier}`);
      throw new AppError(`No models configured for tier: ${req.body.tier}`, 503);
    }
  const attempts:{candidate:RoutingTargetSchema,reason:string}[]=[];
  let hadFailure = false;
  const TOTAL_BUDGET_MS = 60_000;
  const start=Date.now();
  const deadline = start + TOTAL_BUDGET_MS;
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
      const remainingBudget = deadline - Date.now();
      if (remainingBudget <= 0)break;
      try {
        for await(const dataChunk of withStreamRetry((signal)=>provider.chatStream(req.body, candidate.upstreamModel, signal),
        { budgetMs: remainingBudget,signal:controller.signal })){
          if (res.destroyed) break;
          if(!sentHeaders){
            res.setHeader("Content-type",'text/event-stream');
            res.setHeader("Connection",'keep-alive');
            res.setHeader("Cache-control","no-cache");
            res.flushHeaders();
            heartbeat=setInterval(() => {
              sendHeartbeat(res);
              }, 15000);
            sentHeaders=true;
          }
          res.write(`data: ${JSON.stringify(dataChunk)}\n\n`);
        }
        attempts.push({candidate:candidate,reason:"Request Succeeded"})
        if (!res.destroyed && !res.writableEnded) {
          res.write("data: [DONE]\n\n");
          res.end();
        }
        return;
      }catch(error){
        lastError = error;
        hadFailure = true;
        attempts.push({candidate:candidate,reason:error instanceof Error?error.message:String(error)});
        if(sentHeaders)throw error;
      }
    }
  }finally{
    logger.info({
      apiKeyID:req.apiKeyId,
      Started:start,
      Finished:Date.now(),
      Time_Remaining:deadline-Date.now(),
      "Attempts":attempts})
  }
  if (hadFailure) throw lastError;
  throw new AppError("No provider candidate succeeded within the time budget", 503);
  }catch(e){
      if (!controller.signal.aborted && !sentHeaders)throw e;
      else if(sentHeaders && !controller.signal.aborted &&!res.destroyed && !res.writableEnded){
        const data:ChatChunk={
          type:"ResponseError",
          delta:null,
          finishReason:e instanceof Error?e.message:String(e),
        }
        res.write(`data: ${JSON.stringify(data)}\n\n`)
      }
      if (!res.destroyed && !res.writableEnded) {
        res.write("data: [DONE]\n\n");
        res.end();
      }
      logger.warn(e instanceof Error?e.message:String(e));
    }finally{
    if(heartbeat)clearInterval(heartbeat);
    res.removeListener('close',abortOnDisconnect);
  }
}

export async function callModel(request: Chats,apiKeyID:string){
  if(request.model){
    const routingTarget = await resolveModel(request.model);
    const provider:LLMProvider=providerRegistry[routingTarget.provider as keyof typeof providerRegistry];
    if (!provider) {
      throw new AppError(`Provider not found: ${routingTarget.provider}`,404);
    }
    if(routingTarget.provider!=routingTarget.InfProvider){
      if(!request.infprovider){
        request.infprovider=routingTarget.InfProvider;
      }
    }else request.infprovider="";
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
    logger.info({
      apiKeyID:apiKeyID,
      model:request.model,
    }
    )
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
  const start=Date.now();
  const deadline = start + TOTAL_BUDGET_MS;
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
      const remainingBudget = deadline - Date.now();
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
    logger.info({
      apiKeyID:apiKeyID,
      Started:start,
      Finished:Date.now(),
      Time_Remaining:deadline-Date.now(),
      "Attempts":attempts})
  }
  if (hadFailure) throw lastError;
  throw new AppError("No provider candidate succeeded within the time budget", 503);
    
}
