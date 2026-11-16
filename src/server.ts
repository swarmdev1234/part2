import { buildApp } from './app.js';
import { config } from './config/env.js';
import { k8sClientFactory } from './modules/kubernetes/k8s.client.js';
import { commandConsumer } from './modules/command-consumer/command.consumer.js';
import { logger } from './utils/logger.js';

async function bootstrap() {
  logger.info(
    {
      env: config.NODE_ENV,
      port: config.PORT,
      host: config.HOST,
      k8sMode: config.KUBERNETES_CONFIG_MODE,
      agentMode: config.AGENT_EXECUTION_MODE,
    },
    'Starting SwarmDev Agent Orchestration Layer (AOL)'
  );

  // 1. Initialize Kubernetes API Client
  k8sClientFactory.initialize();

  // 2. Start BullMQ Queue Consumer
  await commandConsumer.start();

  // 3. Build & Start Fastify App
  const app = await buildApp();

  await app.listen({
    port: config.PORT,
    host: config.HOST,
  });

  logger.info(`SwarmDev AOL HTTP server listening at http://${config.HOST}:${config.PORT}`);

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Received termination signal; starting graceful shutdown');

    try {
      await commandConsumer.stop();
      await app.close();
      logger.info('AOL shutdown completed cleanly');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during AOL graceful shutdown');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Fatal error during AOL startup');
  process.exit(1);
});
