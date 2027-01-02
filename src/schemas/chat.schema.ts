import { z } from "zod";

export const MessageSchema = z.object({
    role: z.enum(["user", "assistant", "ai", "system"]),
    content: z.string().min(1),
});

export const ChatSchema = z.object({
    messages: z.array(MessageSchema).min(1),
    model: z.string().optional(),
    infprovider:z.string().optional(),
    temperature: z.number().min(0.0).max(1.0).default(0),
    maxTokens: z.number().int().positive().optional(),
    tier:z.enum(["cheap","smart"]).default("cheap"),
    stream:z.boolean().default(false),
    stream_options: z.object({ include_usage: z.boolean().default(false)}).optional(),
})

export class ChatResponse{
    id:string;
    message:string;
    model:string;
    token_usage:number;
    cost:number;
    constructor(id:string,mess:string,model:string,tokens_usage:number,cost:number=0){
        this.id=id;
        this.message=mess;
        this.model=model;
        this.token_usage=tokens_usage;
        this.cost=cost;
    }
}

export type ChatChunk={
    type:"ResponseData"|"ResponseError";
    delta: string|null;
    finishReason: string | null;
    usage?: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
        cost:number;
    };
}

export type Chats = z.infer<typeof ChatSchema>;
export type Messages = z.infer<typeof MessageSchema>;