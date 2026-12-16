import type {Chats,ChatResponse,ChatChunk} from "../schemas/chat.schema.js";


export interface LLMProvider {
    chat(request: Chats,model:string,controller:AbortSignal): Promise<ChatResponse>;
    chatStream(request:Chats,model:string,signal:AbortSignal):AsyncIterable<ChatChunk>;
}