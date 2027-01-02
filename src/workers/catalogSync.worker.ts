import {Worker} from 'bullmq';
import { env } from '../config/env.schema.js';
import { logger } from '../lib/logger.js';
import { syncModels } from '../services/catalogSync.service.js';
import {getMappedOpenRouterCatalog} from '../catalog/providers/openrouter/openrouter.client.js';
import { getMappedHuggingFaceCatalog } from '../catalog/providers/huggingface/huggingface.client.js';
import { getMappedGeminiCatalog } from '../catalog/providers/gemini/gemini.client.js';
import { AppError } from '../lib/errors.js';

export const CatalogSyncWorker=new Worker('Model-Sync-Queue',async(job)=>{
    logger.info(
      { jobId: job.id, jobName: job.name,provider:job.data.provider },
      "Starting catalog synchronization job",
    );
    switch(job.data.provider){
      case "OpenRouter":
        await syncModels(getMappedOpenRouterCatalog);
        break;
      case "HuggingFace":
        await syncModels(getMappedHuggingFaceCatalog);
        break;
      case "Gemini":
        await syncModels(getMappedGeminiCatalog);
        break;
      default:
        throw new AppError(`Unsupported Catalog Provider ${job.data.provider}`,500);
    }
},{connection:{url:env.REDIS_URL},concurrency:1});


CatalogSyncWorker.on('completed',(job)=>{
    logger.info(
    { jobId: job.id, jobName: job.name,provider:job.data.provider },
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
      provider:job?.data?.provider
    },
    "Catalog sync job failed",
  );
});

CatalogSyncWorker.on("error", (error) => {
  logger.error({ err: error }, "Catalog worker error");
});