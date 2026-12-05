import http from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { sweepExpiredPools } from './modules/pools/pools.service.js';
import { initSocketServer } from './sockets/socket.server.js';

async function bootstrap() {
  await connectDatabase();

  const app = createApp();
  const server = http.createServer(app);
  initSocketServer(server);

  const sweepTimer = setInterval(() => {
    sweepExpiredPools().catch((err) => {
      logger.error({ err }, 'Error in pool expiry sweeper');
    });
  }, env.POOL_EXPIRY_SWEEP_INTERVAL_MS);

  server.listen(env.PORT, env.HOST, () => {
    logger.info({ port: env.PORT, host: env.HOST }, 'SocietyPool API server running');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down SocietyPool API server');
    clearInterval(sweepTimer);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Failed to start SocietyPool API');
  process.exit(1);
});
