import { registerCatalogSyncJob } from "./src/jobs/catalogSync.job.js";
import { CatalogSyncWorker } from "./src/workers/catalogSync.worker.js";
import { logger } from "./src/lib/logger.js";
import {modelSyncQueue} from './src/jobs/catalogSync.job.js';
async function startWorker() {
  try {
    await registerCatalogSyncJob();

    logger.info("Catalog sync scheduler registered");
    logger.info("Catalog sync worker started");
  } catch (error) {
    logger.error({ err: error }, "Failed to start catalog worker");
    process.exit(1);
  }
}

async function shutdown(signal: string) {

  try {
    await CatalogSyncWorker.close();
    await modelSyncQueue.close();
    logger.info("Catalog worker,Queue shut down successfully");
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, "Error during worker shutdown");
    process.exit(1);
  }
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

void startWorker();