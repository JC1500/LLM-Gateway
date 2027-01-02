import { env } from "../config/env.schema.js";
import { type LLMProvider } from "./types.js";
import { ChatResponse } from "../schemas/chat.schema.js";
import type { ChatChunk, Chats } from "../schemas/chat.schema.js";
import {AuthError,BadRequestError,ProviderError,RateLimitError} from "../lib/errors.js";
import {parseRetryAfter} from '../resilience/retry.js'
import { z } from "zod";
import { logger } from "../lib/logger.js";

const OpenRouterSuccessSchema = z.object({
  id: z.string(),
  model: z.string(),
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable(),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({
      total_tokens: z.number().optional(),
      cost: z.number().optional(),
    })
    .optional(),
});

const OpenRouterErrorSchema = z.object({
  error: z
    .object({
      code: z.number().optional(),
      message: z.string().optional(),
    })
    .optional(),
});

export class OpenRouterProvider implements LLMProvider{
  async chat(request: Chats, model: string,signal:AbortSignal){
    const startedAt = Date.now();
    let outcome: "success" | "error" = "error";
    let tokens = 0;
    let cost = 0;

    try {
      let response: Response;
      try {
        response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            messages: request.messages,
          }),
          signal: signal,
        });
      } catch(e) {
        if (signal.aborted) {
          throw new ProviderError("OpenRouter request was aborted", false);
        }
        throw new ProviderError(e instanceof Error?e.message:String(e),true);
      }
      
      let raw: unknown;
      try {
        raw = await response.json();
      } catch {
        throw new ProviderError("Can't parse the received data from the OpenRouterprovider....",true);
      }

      if (!response.ok) {
        const parsedError = OpenRouterErrorSchema.safeParse(raw);
        const errorData = parsedError.success ? parsedError.data.error : undefined;
        const code = response.status;
        const message = errorData?.message ?? "OpenRouter request failed";
        if (code === 400) throw new BadRequestError(message, 400);
        if (code === 401) throw new AuthError("Check the OpenRouter API key", 401);
        if (code === 429){
          throw new RateLimitError(parseRetryAfter(response.headers.get("Retry-After")??"")??undefined,);
        }
        if(code==502|| code==503)throw new ProviderError(message);
        throw new ProviderError(message,true);
      
      }

      const parsed = OpenRouterSuccessSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ProviderError("Can't parse the data that the OpenRouterprovider returned",true);
      }

      const data = parsed.data;
      const content = data.choices[0].message.content;
      if (content === null) throw new ProviderError("OpenRouterProvider returned NONE",true);

      const res = new ChatResponse(
        data.id,
        content,
        data.model,
        data.usage?.total_tokens ?? 0,
      );

      if (typeof data.usage?.cost === "number") res.cost = data.usage.cost;
      tokens = res.token_usage;
      cost = res.cost;
      outcome = "success";
      return res;
    } finally {
      logger.info({
        Provider: "OpenRouter",
        Model: model,
        Outcome: outcome,
        TokensUsed: tokens,
        cost,
        LatencyMs: Math.round(Date.now() - startedAt),
      });
    }
  }
  async *chatStream(request:Chats,model:string,signal:AbortSignal):AsyncIterable<ChatChunk>{
    let outcome:"Success"|"Failure"|"User Aborted"="Failure",tokens=0,cost=0,dataSent=false;
    const startedAt=Date.now();
    let response;
    try{
      response = await fetch('https://openrouter.ai/api/v1/responses', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
          'Content-Type': 'application/json',
        },
        signal:signal,
        body: JSON.stringify({
          model: model,
          input: request.messages,
          temperature:request.temperature,
          stream: true,
        }),
      });
    }catch(e){
      if (signal.aborted) {
          throw new ProviderError("OpenRouter request was aborted", false);
        }
        throw new ProviderError(e instanceof Error?e.message:String(e),true);
    }
      if(!response.ok){
        if (response.status===400)throw new BadRequestError("Invalid Parameters.Check the parameters of the request.");
        if (response.status === 401) throw new AuthError("Check the OpenRouter API key", 401);
        if (response.status === 429){
          throw new RateLimitError(parseRetryAfter(response.headers.get("Retry-After")??"")??undefined,);
        }
        if(response.status==502|| response.status==503)throw new ProviderError('OpenRouter Server Unvavailable',true);
        throw new ProviderError(await response.text(),true);
      }
      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('OpenRouter Response body is not readable');
      }
      const decoder = new TextDecoder();
      let buffer = '';

      try { 
        let finished=false;
        while (!finished) {
          const { done, value } = await reader.read();
          if (done){
            finished=true;
            break;
          }
          buffer += decoder.decode(value, { stream: true });

          
          while (true) {
            const lineEnd = buffer.indexOf('\n');
            if (lineEnd === -1) break;

            const line = buffer.slice(0, lineEnd).trim();
            buffer = buffer.slice(lineEnd + 1);

            
            if (line.startsWith(':')) continue;

            if (line.startsWith('data: ')) {
              const data = line.slice(6);
              if (data === '[DONE]') {
                outcome='Success';
                finished=true;
                break;
              }
                const parsed = JSON.parse(data);
                let chunk: ChatChunk|undefined=undefined;
                if (parsed.type === 'response.failed'){
                  chunk={type:"ResponseError",delta:null,finishReason:parsed.response.error?.message ?? 'Response failed'};
                }else if (parsed.type === 'response.incomplete') {
                  chunk={type:"ResponseError",delta:null,finishReason:`Response incomplete: ${parsed.response.incomplete_details?.reason ?? 'unknown reason'}`};
                }else if (parsed.type === 'response.output_text.delta') {
                  chunk={type:"ResponseData",delta:parsed.delta,finishReason:null};
                }else if (parsed.type==='response.completed'){
                  outcome="Success";
                  cost=parsed.response?.usage?.cost??0;
                  tokens=parsed.response?.usage?.total_tokens??0;
                  chunk={
                    type:"ResponseData",
                    finishReason:"Response Completed",
                    delta:null,
                    usage:{
                      promptTokens:parsed.response?.usage?.input_tokens??-1,
                      completionTokens:parsed.response?.usage?.output_tokens??-1,
                      totalTokens:parsed.response?.usage?.total_tokens??-1,
                      cost:parsed.response?.usage?.cost??-1,
                    }
                  }
                }
                if(chunk){
                  dataSent=true;
                  yield chunk;}
            }
          }
        }
      } finally {
        try {
          await reader.cancel();
        } catch (error) {
          if (!signal.aborted) throw error;
        }
        if(signal.aborted&&dataSent)outcome="User Aborted";
        logger.info({
        Provider: "OpenRouter",
        Model: model,
        Outcome: outcome,
        TokensUsed: tokens,
        Cost:cost,
        LatencyMs: Math.round(Date.now()-startedAt),
      });
    }
  }
}
