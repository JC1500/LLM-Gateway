import { env } from "../config/env.schema.js";
import { type LLMProvider } from "./types.js";
import { ChatResponse } from "../schemas/chat.schema.js";
import type { Chats } from "../schemas/chat.schema.js";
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
    const startedAt = performance.now();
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
      } catch {
        if (signal.aborted) {
          throw new ProviderError("OpenRouter request was aborted", false);
        }
        throw new ProviderError("Provider Error",true);
      }
      
      let raw: unknown;
      try {
        raw = await response.json();
      } catch {
        throw new ProviderError("Can't parse the received data from the provider....",true);
      }

      if (!response.ok) {
        const parsedError = OpenRouterErrorSchema.safeParse(raw);
        const errorData = parsedError.success ? parsedError.data.error : undefined;
        const code = response.status;
        const message = errorData?.message ?? "OpenRouter request failed";
        if (code === 400) throw new BadRequestError(message, 400);
        if (code === 401) throw new AuthError("Check the OpenRouter API key", 401);
        if (code === 429){
          throw new RateLimitError(parseRetryAfter(response.headers.get("Retry-After"))??undefined,);
        }
        if(code==502|| code==503)throw new ProviderError(message);
        throw new ProviderError(message,true);
      
      }

      const parsed = OpenRouterSuccessSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ProviderError("Can't parse the data that the provider returned",true);
      }

      const data = parsed.data;
      const content = data.choices[0].message.content;
      if (content === null) throw new ProviderError("Provider returned NONE",true);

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
        LatencyMs: Math.round(performance.now() - startedAt),
      });
    }
  }
}
