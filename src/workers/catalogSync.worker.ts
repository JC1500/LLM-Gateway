import {Worker} from 'bullmq';
import { env } from '../config/env.schema.js';
import { logger } from '../lib/logger.js';
import { syncOpenRouterModels } from '../services/catalogSync.service.js';

export const CatalogSyncWorker=new Worker('Model-Sync-Queue',async(job)=>{
    logger.info(
      { jobId: job.id, jobName: job.name },
      "Starting catalog synchronization job",
    );
    await syncOpenRouterModels();
},{connection:{url:env.REDIS_URL},concurrency:1});


CatalogSyncWorker.on('completed',(job)=>{
    logger.info(
    { jobId: job.id, jobName: job.name },
    "Catalog sync job completed",
  );

})

CatalogSyncWorker.on("failed", (job, error) => {
  logger.error(
    {
      jobId: job?.id,
      jobName: job?.name,
      attemptsMade: job?.attemptsMade,
      err: error,
    },
    "Catalog sync job failed",
  );
});

CatalogSyncWorker.on("error", (error) => {
  logger.error({ err: error }, "Catalog worker error");
});