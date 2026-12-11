import {
  InferenceClient,
  InferenceClientHubApiError,
  InferenceClientProviderApiError,
} from "@huggingface/inference";
import { env } from "../config/env.schema.js";
import { type LLMProvider } from "./types.js";
import { ChatResponse } from "../schemas/chat.schema.js";
import type { Chats } from "../schemas/chat.schema.js";
import {
  AppError,
  AuthError,
  BadRequestError,
  ModelNotFoundError,
  ProviderError,
  RateLimitError,
} from "../lib/errors.js";
import { logger } from "../lib/logger.js";
export class HuggingFaceProvider implements LLMProvider {
  async chat(request: Chats, model: string, signal: AbortSignal): Promise<ChatResponse> {
    const client = new InferenceClient(env.HUGGINGFACE_ACCESS_TOKEN);
    const startedAt = performance.now();
    let outcome: "success" | "error" = "error";
    let tokens = 0;
    let cost = 0;

    try {
      let response;
      try {
        response = await client.chatCompletion(
          {
            model,
            messages: request.messages,
            max_tokens: request.maxTokens ?? 512,
          },
          { signal, retry_on_error: false },
        );
      } catch (error: unknown) {
        if (signal.aborted) {
          throw new ProviderError("Hugging Face request was aborted", false);
        }
        if (
          error instanceof InferenceClientProviderApiError ||
          error instanceof InferenceClientHubApiError
        ) {
          const status = error.httpResponse.status;
          if (status === 400) throw new BadRequestError(error.message);
          if (status === 401 || status === 403) {
            throw new AuthError("Check the Hugging Face API key", status);
          }
          if (status === 402) {
            const body = error.httpResponse.body;
            throw new AppError(typeof body === "string"? body: String(body.error),402,true);
          }
          if (status === 404) throw new ModelNotFoundError(model);
          if (status === 429) throw new RateLimitError();
          if(status==502|| status==503|| status ===504)throw new ProviderError(error.message,true);
        }
        throw new ProviderError(
          error instanceof Error ? error.message : String(error),
          error instanceof TypeError,
        );
      }

      const content =
        typeof response?.choices?.[0]?.message?.content === "string"
          ? response.choices[0].message.content
          : "";

      if (!content) {
        throw new ProviderError("Hugging Face returned no text content");
      }

      outcome = "success";
      return new ChatResponse(
        String(response.id ?? `${request.model}-${Date.now()}`),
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
        cost,
        LatencyMs: Math.round(performance.now() - startedAt),
      });
    }
  }
}