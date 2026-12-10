import { loadWorkerConfig } from './config/worker-env.js';
import { ExecutionRunner } from './execution/execution.runner.js';
import { logger } from './utils/logger.js';

async function main() {
  const startedAt = Date.now();
  const config = loadWorkerConfig();

  logger.info(
    {
      agentId: config.AGENT_ID,
      executionId: config.EXECUTION_ID,
      commandId: config.COMMAND_ID,
      correlationId: config.CORRELATION_ID,
      repository: config.REPO_FULL_NAME,
      taskType: config.TASK_TYPE,
      issueNumber: config.TASK_ISSUE_NUMBER || null,
      baseBranch: config.BASE_BRANCH,
      targetBranch: config.TARGET_BRANCH,
      provider: config.CODING_AGENT_PROVIDER,
      model: config.CODING_AGENT_MODEL,
      executionMode: config.AGENT_EXECUTION_MODE,
      workspacePath: config.AGENT_WORKSPACE_PATH,
    },
    `Initializing SwarmDev Agent Worker for ${config.REPO_FULL_NAME}`
  );

  const runner = new ExecutionRunner(config);

  // Handle graceful shutdown signals
  process.on('SIGTERM', () => {
    logger.warn(
      { executionId: config.EXECUTION_ID, durationMs: Date.now() - startedAt },
      'Agent Worker received SIGTERM; initiating graceful termination'
    );
    process.exit(143);
  });

  process.on('SIGINT', () => {
    logger.warn(
      { executionId: config.EXECUTION_ID, durationMs: Date.now() - startedAt },
      'Agent Worker received SIGINT; terminating'
    );
    process.exit(130);
  });

  try {
    await runner.run();
    logger.info(
      { executionId: config.EXECUTION_ID, durationMs: Date.now() - startedAt },
      'Agent Worker completed task successfully; exiting with code 0'
    );
    process.exit(0);
  } catch (error) {
    logger.error(
      {
        executionId: config.EXECUTION_ID,
        durationMs: Date.now() - startedAt,
        error: (error as Error).message,
      },
      'Agent Worker terminated with error; exiting with code 1'
    );
    process.exit(1);
  }
}

main();
