import {Queue} from 'bullmq';
import { env } from '../config/env.schema.js';
export const modelSyncQueue=new Queue('Model-Sync-Queue',{connection:{
    url:env.REDIS_URL,
}})


export async function registerCatalogSyncJob() {
  await modelSyncQueue.upsertJobScheduler("Model-catalog-Scheduler",{every: 24 * 60 * 60 * 1000,},
    {
      name: "Model-Sync",
      data: {},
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
