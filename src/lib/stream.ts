import { RateLimitError,BadRequestError,AuthError,ProviderError } from "./errors.js";
import { ChatChunk } from "../schemas/chat.schema.js";
import { parseRetryAfter } from "../resilience/retry.js";
import { Response } from "express";




export async function sendHeartbeat(res:Response){
    if(!res.destroyed&&!res.writableEnded)
        res.write(":Keep-Alive\n\n");
}



// async function* parseStream(response:Response) {
//     if(!response.ok){
//         if (response.status===400)throw new BadRequestError("Invalid Parameters.Check the parameters of the request.");
//         if (response.status === 401) throw new AuthError("Check the OpenRouter API key", 401);
//         if (response.status === 429){
//           throw new RateLimitError(parseRetryAfter(response.headers.get("Retry-After"))??undefined,);
//         }
//         if(response.status==502|| response.status==503)throw new ProviderError('OpenRouter Server Unvavailable',true);
//         throw new ProviderError(await response.text(),true);
//       }
//       const reader = response.body?.getReader();
//       if (!reader) {
//         throw new Error('Response body is not readable');
//       }
//       const decoder = new TextDecoder();
//       let buffer = '';
//       try { 
//         while (true) {
//           const { done, value } = await reader.read();
//           if (done){
//             break;
//           }
//           buffer += decoder.decode(value, { stream: true });

          
//           while (true) {
//             const lineEnd = buffer.indexOf('\n');
//             if (lineEnd === -1) break;

//             const line = buffer.slice(0, lineEnd).trim();
//             buffer = buffer.slice(lineEnd + 1);

            
//             if (line.startsWith(':')) continue;

//             if (line.startsWith('data: ')) {
//               const data = line.slice(6);
//               if (data === '[DONE]') {
//                 break;
//               }
//               try {
//                 const parsed = JSON.parse(data);
//                 let chunk: ChatChunk|undefined=undefined;
//                 if (parsed.type === 'response.failed'){
//                   chunk={type:"ResponseError",delta:null,finishReason:parsed.response.error?.message ?? 'Response failed'};
//                 }else if (parsed.type === 'response.incomplete') {
//                   chunk={type:"ResponseError",delta:null,finishReason:`Response incomplete: ${parsed.response.incomplete_details?.reason ?? 'unknown reason'}`};
//                 }else if (parsed.type === 'response.output_text.delta') {
//                   chunk={type:"ResponseData",delta:parsed.delta,finishReason:null};
//                 }else if (parsed.type==='response.completed'){
//                   outcome="Success";
//                   cost=parsed.response?.usage?.cost??0;
//                   tokens=parsed.response?.usage?.total_tokens??0;
//                   chunk={
//                     type:"ResponseData",
//                     finishReason:"Response Completed",
//                     delta:null,
//                     usage:{
//                       promptTokens:parsed.response?.usage?.input_tokens??0,
//                       completionTokens:parsed.response?.usage?.output_tokens??0,
//                       totalTokens:parsed.response?.usage?.total_tokens??0,
//                       cost:parsed.response?.usage?.cost??0,
//                     }
//                   }
//                 }
//                 if(chunk) yield chunk;
//               } catch (error) {
//                 throw error;
//               }
//             }
//           }
//         }
//     }
// }