import { env } from './config/env.js';
import { createApp } from './app.js';
import {
  startTempCleanupScheduler,
  stopTempCleanupScheduler,
} from './services/tempStorageService.js';

const app = createApp();

startTempCleanupScheduler();

const server = app.listen(env.port, env.host, () => {
  console.log(
    `[MohiSave] Server listening on http://${env.host}:${env.port} (${env.nodeEnv})`
  );
  if (env.publicUrl) {
    console.log(`[MohiSave] Public URL configured: ${env.publicUrl}`);
  }
});

function shutdown(signal) {
  console.log(`[MohiSave] Received ${signal}, shutting down gracefully...`);
  stopTempCleanupScheduler();
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
