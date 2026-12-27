import { env, isProduction, validateProductionEnv } from './config/env.js';
import app from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { ensureDefaultSettings } from './modules/wallet/wallet.service.js';
import { registerJobs } from './jobs/index.js';

const envProblems = validateProductionEnv();
if (envProblems.length) {
  console.error('[boot] Production environment invalid:\n - ' + envProblems.join('\n - '));
  process.exit(1);
}

// Never accept writes before the unique indexes and settings are ready.
const connection = await connectDB();
if (isProduction && !connection) {
  console.error('[boot] Database unavailable. Restart the worker when the database is ready.');
  process.exit(1);
}
if (connection) {
  try {
    const topology = await connection.connection.db.admin().command({ hello: 1 });
    if (!topology.setName && topology.msg !== 'isdbgrid') {
      throw new Error('Transactions require a replica set or sharded cluster.');
    }
    await Promise.all(Object.values(connection.models).map(model => model.init()));
    await ensureDefaultSettings();
  } catch (error) {
    console.error('[boot] Could not initialize the replica set, indexes or settings.', error.codeName || error.name);
    await disconnectDB();
    process.exit(1);
  }
}

const server = app.listen(env.port, () => {
  console.log(`[server] Samadhan API listening on port ${env.port}`);
  if (connection) registerJobs();
});

server.on('error', (error) => {
  console.error('[server] Failed to start', error.code);
  shutdown('listen failure', 1);
});

let isShuttingDown = false;

const shutdown = (signal, exitCode = 0) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[server] ${signal} received. Closing HTTP server...`);

  server.close(async () => {
    await disconnectDB();
    process.exit(exitCode);
  });

  // Do not hang forever if a socket refuses to close.
  setTimeout(() => {
    console.error('[server] Forced shutdown after timeout.');
    process.exit(1);
  }, 10_000).unref();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection:', reason?.name);
  shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (error) => {
  console.error('[server] Uncaught exception:', error.name);
  shutdown('uncaughtException', 1);
});
