import { OpenRouterProvider } from "./openrouter.provider.js";
import { GeminiProvider } from "./gemini.provider.js";
import { HuggingFaceProvider } from "./huggingface.provider.js";
export const providerRegistry = {
  OpenRouter: new OpenRouterProvider(),
  Gemini: new GeminiProvider(),
  HuggingFace:new HuggingFaceProvider(),
  // anthropic:,
};