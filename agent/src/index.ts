import { loadWorkerConfig } from './config/worker-env.js';
import { ExecutionRunner } from './execution/execution.runner.js';
import { logger } from './utils/logger.js';

async function main() {
  logger.info('Initializing SwarmDev Agent Worker process');

  const config = loadWorkerConfig();
  const runner = new ExecutionRunner(config);

  // Handle graceful shutdown signals
  process.on('SIGTERM', () => {
    logger.warn('Agent Worker received SIGTERM; initiating graceful termination');
    process.exit(143);
  });

  process.on('SIGINT', () => {
    logger.warn('Agent Worker received SIGINT; terminating');
    process.exit(130);
  });

  try {
    await runner.run();
    logger.info('Agent Worker completed task successfully; exiting with code 0');
    process.exit(0);
  } catch (error) {
    logger.error({ error: (error as Error).message }, 'Agent Worker terminated with error; exiting with code 1');
    process.exit(1);
  }
}

main();
