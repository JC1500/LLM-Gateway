import { env } from "../config/env.schema.js";
import {
  AuthError,
  BadRequestError,
  ModelNotFoundError,
  ProviderError,
  RateLimitError,
} from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { ChatChunk, Chats } from "../schemas/chat.schema.js";
import { ChatResponse } from "../schemas/chat.schema.js";
import { LLMProvider } from "./types.js";
import { z } from "zod";
const GeminiSuccessSchema = z.object({
  id: z.string().min(1),
  status: z.string(),
  usage:z.object({
      cost:z.float64().optional().nullable(),
      total_tokens:z.number().optional().nullable(),
      total_input_tokens:z.number().optional().nullable(),
      total_output_tokens:z.number().optional().nullable(),
      total_cached_tokens:z.number().optional().nullable(),
      total_thought_tokens:z.number().optional().nullable(),
    }),
    steps:z.array(
    z.discriminatedUnion("type", [
      z.object({
        type: z.literal("thought"),
        signature: z.string().optional().nullable(),
      }),
      z.object({
        type: z.literal("model_output"),
        content: z.array(
          z.object({
            type:z.literal("text"),
            text: z.string(),
          }))}),
    ])
  ),
});

export class GeminiProvider implements LLMProvider {
  async chat(request: Chats, model: string, signal: AbortSignal): Promise<ChatResponse> {
    const startedAt = performance.now();
    let outcome: "success" | "error" = "error";
    let totalTokens=0,totalInputTokens=0,TotalOutputTokens,TotalThoughtTokens=0,totalCachedTokens=0;
    let cost = 0;
    try {
      let response;
      try {
        response=await fetch('https://generativelanguage.googleapis.com/v1beta/interactions',{
        method:"POST",
        headers:{
          'x-goog-api-key':env.GEMINI_API_KEY,
          'Content-type':'application/json',
        },
        body:JSON.stringify({
          input:request.messages,
          model:model,
          temperature:request.temperature,
          max_tokens:request.maxTokens??512,
        }),
        signal:signal,
      });
      } catch (error: unknown) {
        if (signal.aborted) {
          throw new ProviderError("Gemini request was aborted", false);
        }
        throw new ProviderError(error instanceof Error?error.message:String(error));
        }
      if(!response.ok){
        if (response?.status === 400) throw new BadRequestError(await response?.text(), 400);
          if (response?.status === 401 || response?.status === 403) throw new AuthError("Check the Gemini API key");
          if (response?.status === 429) throw new RateLimitError();
          if (response?.status === 404) throw new ModelNotFoundError(model);
          if(response?.status==502|| response?.status==503)throw new ProviderError(await response.text(),true);
          throw new ProviderError(await response.text());
      }
      let data;
      try{
        data=await response.json();
      }catch{
        throw new ProviderError("Can't parse the received data from the Gemini provider....",true);
      }
      const parsed=GeminiSuccessSchema.safeParse(data);
      if (!parsed.success) {
        throw new ProviderError("Can't parse the data that the provider returned");
      }
      const text = parsed.data.steps
      .filter(step => step.type === "model_output")
      .flatMap(step => step.content)
      .filter(content => content.type === "text")
      .map(content => content.text)
      .join("");
      if (!text) throw new ProviderError("Gemini returned no text content");
      const result = new ChatResponse(
        parsed.data.id,
        text,
        model,
        parsed.data.usage.total_tokens??-1,
      );
      outcome = "success";
      totalTokens=parsed.data.usage.total_tokens??-1;
      totalInputTokens=parsed.data.usage.total_input_tokens??-1;
      TotalOutputTokens=parsed.data.usage.total_output_tokens??-1;
      TotalThoughtTokens=parsed.data.usage.total_thought_tokens??-1;
      totalCachedTokens=parsed.data.usage.total_cached_tokens??-1;
      cost=parsed.data.usage.cost??-1;
      return result;
    } finally {
      logger.info({
        Provider: "Gemini",
        Model: model,
        Outcome: outcome,
        totalInputTokens,
        TotalOutputTokens,
        TotalThoughtTokens,
        totalCachedTokens,
        totalTokens,
        cost,
        LatencyMs: Math.round(performance.now() - startedAt),
      });
    }
  }
  async *chatStream(request:Chats,model:string,signal:AbortSignal):AsyncIterable<ChatChunk>{
    let outcome:"Success"|"Failure"|"User Aborted"="Failure",cost=0,dataSent=false;
    let totalTokens=0,totalInputTokens=0,totalOutputTokens,totalThoughtTokens=0,totalCachedTokens=0;
    const startedAt=Date.now();
    try{
      let response;
      try {
        response=await fetch('https://generativelanguage.googleapis.com/v1beta/interactions',{
        method:"POST",
        headers:{
          'x-goog-api-key':env.GEMINI_API_KEY,
          'Content-type':'application/json',
        },
        body:JSON.stringify({
          input:request.messages,
          model:model,
          stream:true,
          temperature:request.temperature,
          max_tokens:request.maxTokens??512,
        }),
        signal:signal,
      });
      } catch (error: unknown) {
        if (signal.aborted) {
          throw new ProviderError("Gemini request was aborted", false);
        }
        throw new ProviderError(error instanceof Error?error.message:String(error));
      }
      if(!response.ok){
        if (response?.status === 400) throw new BadRequestError(await response?.text(), 400);
          if (response?.status === 401 || response?.status === 403) throw new AuthError("Check the Gemini API key");
          if (response?.status === 429) throw new RateLimitError();
          if (response?.status === 404) throw new ModelNotFoundError(model);
          if(response?.status==502|| response?.status==503)throw new ProviderError(await response.text(),true);
          throw new ProviderError(await response.text());
      }
      const reader=response.body?.getReader();
      if (!reader) {
        throw new Error('Response body is not readable');
      }
      const decoder=new TextDecoder();
      try{
      let buffer = '';
        let finished=false;
        while(!finished){
          const {done,value}=await reader.read();
          if(done){
            finished=true;
            break;
          }
          buffer+=decoder.decode(value,{stream:true});
          while(true){
            const lineEnd=buffer.indexOf('\n');
            if(lineEnd==-1)break;
            buffer=buffer.slice(lineEnd+1);
            const line = buffer.slice(0, lineEnd).trim();
            if(line.charAt(0)==':')continue;
            if(line.startsWith('data:')){
              const data=line.slice(6);
              if (data === '[DONE]') {
                outcome='Success';
                finished=true;
                break;
              }
              const parsed=JSON.parse(data);
              let chunk:ChatChunk|undefined;
              if(parsed.event_type==='step.delta'&& parsed.delta.type==='text'){
                chunk={type:"ResponseData",delta:parsed.delta.text,finishReason:null};
              }else if(parsed.event_type==='interaction.completed'){
                totalInputTokens=parsed.interaction.usage.total_input_tokens??-1;
                totalOutputTokens=parsed.interaction.usage.total_input_tokens??-1;
                totalThoughtTokens=parsed.interaction.usage.total_input_tokens??-1;
                totalTokens=parsed.interaction.usage.total_tokens??-1;
                totalCachedTokens=parsed.interaction.usage.total_cached_tokens??-1;
                outcome='Success';
                chunk={
                  type:"ResponseData",
                    finishReason:"Response Completed",
                    delta:null,
                    usage:{
                      promptTokens:totalInputTokens,
                      completionTokens:totalOutputTokens,
                      totalTokens:totalTokens,
                      cost:-1,
                  }
                }
              }else if(parsed.event_type==='error'){
                chunk={type:"ResponseError",delta:null,finishReason:parsed.error ?? 'Response failed'};
              }
              if(chunk){
                dataSent=true;
                yield chunk;
              }
            }
          }
        }
      }finally{
        try {
          await reader.cancel();
        } catch (error) {
          if (!signal.aborted) throw error;
        }
      }
    }finally{
      if(dataSent&&!signal.aborted){
        outcome="User Aborted";
      }
      logger.info({
        Provider: "Gemini",
        Model: model,
        Outcome: outcome,
        totalInputTokens,
        totalOutputTokens,
        totalThoughtTokens,
        totalTokens,
        cost,
        LatencyMs: Math.round(performance.now() - startedAt),
      })
    }
  }
}
