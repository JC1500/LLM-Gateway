import {Queue} from 'bullmq';
import { env } from '../config/env.schema.js';
import { providerRegistry } from '../providers/registry.js';
export const modelSyncQueue=new Queue('Model-Sync-Queue',{connection:{
    url:env.REDIS_URL,
}})

export async function registerCatalogSyncJob() {
  for(const provider in providerRegistry){
    await modelSyncQueue.upsertJobScheduler(`Model-catalog-Scheduler-${provider}`,{every: 24 * 60 * 60 * 1000,},
      {
        name: `Model-Sync-${provider}`,
        data: {provider:provider},
        opts: {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: 5000,
          },
          removeOnComplete: 10,
          removeOnFail: 50,
        },
      },
    );

  }
}
