import { env } from "../config/env.schema.js";
import { type LLMProvider } from "./types.js";
import { ChatResponse, ChatChunk } from "../schemas/chat.schema.js";
import type { Chats } from "../schemas/chat.schema.js";
import {
  AuthError,
  BadRequestError,
  ModelNotFoundError,
  ProviderError,
  RateLimitError,
} from "../lib/errors.js";
import { logger } from "../lib/logger.js";

export class HuggingFaceProvider implements LLMProvider {
  async chat(
    request: Chats,
    model: string,
    signal: AbortSignal,
  ): Promise<ChatResponse> {
    const startedAt = Date.now();
    let outcome: "success" | "error" = "error";
    let tokens = 0;
    let cost = -1;

    try {
      let response;
      try {
        response = await fetch(
          "https://router.huggingface.co/v1/chat/completions",
          {
            headers: {
              Authorization: `Bearer ${env.HUGGINGFACE_ACCESS_TOKEN}`,
              "Content-Type": "application/json",
            },
            method: "POST",
            body: JSON.stringify({
              messages: request.messages,
              temperature: request.temperature,
              max_tokens: request.maxTokens ?? 512,
              model: model,
            }),
            signal: signal,
          },
        );
      } catch (error) {
        if (signal.aborted) {
          throw new ProviderError("Hugging Face request was aborted", false);
        }
        throw new ProviderError(
          error instanceof Error ? error.message : String(error),
          false,
        );
      }
      let raw;
      try {
        raw = await response.json();
      } catch {
        throw new ProviderError(
          "Can't parse the received data from the provider....",
          true,
        );
      }
      if (!response.ok) {
        const status = response.status;
        if (status === 400 || status == 422)
          throw new BadRequestError(response.statusText);
        if (status === 401 || status === 403)
          throw new AuthError("Check the model or the hugging face key");
        if (status === 404) throw new ModelNotFoundError(await response.text());
        if (status === 429 || status === 408) throw new RateLimitError();
        if (status == 502 || status == 503 || status === 504)
          throw new ProviderError(await response.text(), true);
        throw new ProviderError(await response.text(), true);
      }

      const content =
        typeof raw.choices?.[0]?.message?.content === "string"
          ? raw.choices[0].message.content
          : "";
      if (!content) {
        throw new ProviderError("Hugging Face returned no text content");
      }
      tokens = raw.usage?.total_tokens ?? 0;
      outcome = "success";
      return new ChatResponse(
        String(raw.id ?? `${request.model}-${Date.now()}`),
        content,
        model,
        tokens,
        cost,
      );
    } finally {
      logger.info({
        Provider: "Hugging Face",
        Model: model,
        Outcome: outcome,
        TokensUsed: tokens,
        cost: cost == -1 ? "Hugging Face Didn't return cost" : cost,
        LatencyMs: Math.round(Date.now() - startedAt),
      });
    }
  }
  async *chatStream(request: Chats,model: string,signal: AbortSignal,): AsyncIterable<ChatChunk> {
    const startedAt = Date.now();
    let outcome: "success" | "error"|"User Aborted" = "error";
    let tokens = 0;
    let cost = -1;
    let dataSent=false;
    try {
      let response;
      try {
        response = await fetch(
          "https://router.huggingface.co/v1/responses",
          {
            headers: {
              Authorization: `Bearer ${env.HUGGINGFACE_ACCESS_TOKEN}`,
              "Content-Type": "application/json",
            },
            method: "POST",
            body: JSON.stringify({
              input: request.messages,
              temperature: request.temperature,
              max_output_tokens: request.maxTokens ?? 512,
              model:model+`${request.infprovider?":"+request.infprovider : ""}`,
              stream: true,
            }),
            signal: signal,
          },
        );
      } catch (error) {
        if (signal.aborted) {
          throw new ProviderError("Hugging Face request was aborted", false);
        }
        throw new ProviderError(
          error instanceof Error ? error.message : String(error),
          false,
        );
      }
      if (!response.ok) {
        const status = response.status;
        if (status === 400 || status == 422)
          throw new BadRequestError(response.statusText);
        if (status === 401 || status === 403)
          throw new AuthError("Check the model or the hugging face key");
        if (status === 404) throw new ModelNotFoundError(await response.text());
        if (status === 429 || status === 408) throw new RateLimitError();
        if (status == 502 || status == 503 || status === 504)
          throw new ProviderError(await response.text(), true);
        throw new ProviderError(await response.text(), true);
      }
      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error("Response body is not readable");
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
                finished=true;
                outcome='success';
                break;
              }
              try {
                const parsed = JSON.parse(data);
                let chunk: ChatChunk|undefined=undefined;
                if (parsed.type === 'response.failed'){
                  chunk={type:"ResponseError",delta:null,finishReason:parsed.response.error?.message ?? 'Response failed'};
                  break;
                }else if (parsed.type === 'response.incomplete') {
                  chunk={type:"ResponseError",delta:null,finishReason:`Response incomplete: ${parsed.response.incomplete_details?.reason ?? 'unknown reason'}`};
                  break;
                }else if (parsed.type === 'response.output_text.delta') {
                  chunk={type:"ResponseData",delta:parsed.delta,finishReason:null};
                }else if (parsed.type==='response.completed'){
                  outcome="success";
                  cost=parsed.response?.usage?.cost??0;
                  tokens=parsed.response?.usage?.total_tokens??0;
                  chunk={
                    type:"ResponseData",
                    finishReason:"Response Completed",
                    delta:null,
                    usage:{
                      promptTokens:parsed.response?.usage?.input_tokens??0,
                      completionTokens:parsed.response?.usage?.output_tokens??0,
                      totalTokens:parsed.response?.usage?.total_tokens??0,
                      cost:parsed.response?.usage?.cost??-1,
                    }
                  }
                }
                if(chunk){
                  dataSent=true;
                  yield chunk;}
              } catch (error) {
                throw error;
              }
            }
          }
        }
      }finally{
        try {
          await reader.cancel();
        }catch(error){
          if (!signal.aborted)throw error;
        }
      }
    }finally {
      if (signal.aborted&&dataSent) {
        outcome = "User Aborted";
      }
      logger.info({
        Provider: "Hugging Face",
        Model: model,
        Outcome: outcome,
        TokensUsed: tokens,
        cost: (cost == -1) ? "Hugging Face Didn't return cost" : cost,
        LatencyMs: Math.round(Date.now() - startedAt),
        });
    }
  }
}