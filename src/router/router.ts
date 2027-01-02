import { getModelById,getModelsByTeir } from "../services/catalog.service.js";
import type { Chats } from "../schemas/chat.schema.js";
import { ModelNotFoundError } from "../lib/errors.js";
import { z } from "zod";


export const RoutingTarget=z.object({
  id:z.string(),
  primaryProvider:z.string(),
  InfProvider:z.string(),
  upstreamModel:z.string(),
}).transform((data) => ({
  publicModel: data.id,
  provider: data.primaryProvider,
  InfProvider:data.InfProvider,
  upstreamModel: data.upstreamModel,
}))

export async function resolveModel(model:string): Promise<z.output<typeof RoutingTarget>> {
    const result=await getModelById(model);
    if(!result) throw new ModelNotFoundError(model);
    const data = RoutingTarget.safeParse(result);
    if (!data.success) throw data.error;
    return data.data;
}


export async function resolveCandidates(tier:"cheap"|"smart"):Promise<z.output<typeof RoutingTarget>[]>{
  const candidates=await getModelsByTeir(tier);
  const RoutingTargetArraySchema=z.array(RoutingTarget);
  const res=await RoutingTargetArraySchema.safeParse(candidates);
  if(!res.success)throw res.error;
  return res.data;
}

export type RoutingTargetSchema = z.infer<typeof RoutingTarget>;