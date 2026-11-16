import { describe, it, expect, beforeEach } from 'vitest';
import { CommandConsumer } from '../../src/modules/command-consumer/command.consumer.js';
import { executionStore } from '../../src/modules/execution-manager/execution.store.js';

describe('CommandConsumer Job Processing', () => {
  let consumer: CommandConsumer;

  const validCreateCommand = {
    schemaVersion: 1,
    commandId: 'cmd_consumer_1',
    correlationId: 'corr_consumer_1',
    commandType: 'CREATE_AGENT',
    agentId: 'agent_consumer_1',
    executionId: 'exec_consumer_1',
    projectId: 'proj_consumer_1',
    requestedBy: 'user_consumer_1',
    repository: {
      repositoryId: 'repo_consumer_1',
      owner: 'example',
      name: 'consumer-repo',
      fullName: 'example/consumer-repo',
      defaultBranch: 'main',
      installationId: 4433,
    },
    task: {
      type: 'GITHUB_ISSUE',
      issueNumber: 88,
      description: 'Consumer integration test',
    },
    git: {
      baseBranch: 'main',
      targetBranch: 'swarmdev/agent-consumer-1',
    },
    agentConfig: { provider: 'mock', model: 'gpt-4o' },
    execution: {
      timeoutSeconds: 1800,
      cpuRequest: '250m',
      cpuLimit: '1',
      memoryRequest: '512Mi',
      memoryLimit: '2Gi',
    },
    createdAt: new Date().toISOString(),
  };

  beforeEach(() => {
    executionStore.clear();
    consumer = new CommandConsumer('test.commands');
  });

  it('processes valid CREATE_AGENT job and registers execution', async () => {
    const result = await consumer.processJob({
      id: 'job_bullmq_1',
      data: validCreateCommand,
    });

    expect(result).toBeDefined();
    const stored = executionStore.getExecution('exec_consumer_1');
    expect(stored).toBeDefined();
    expect(stored?.agentId).toBe('agent_consumer_1');
  });

  it('rejects malformed command payload and throws validation error', async () => {
    const invalidData = {
      ...validCreateCommand,
      commandType: 'CREATE_AGENT',
      repository: null, // Invalid
    };

    await expect(
      consumer.processJob({
        id: 'job_bullmq_err',
        data: invalidData,
      })
    ).rejects.toThrow(/Invalid command payload/);
  });

  it('processes CANCEL_AGENT job cleanly', async () => {
    // First register execution
    await consumer.processJob({
      id: 'job_bullmq_1',
      data: validCreateCommand,
    });

    // Then send cancel
    const cancelData = {
      schemaVersion: 1,
      commandId: 'cmd_cancel_consumer_1',
      correlationId: 'corr_consumer_1',
      commandType: 'CANCEL_AGENT',
      agentId: 'agent_consumer_1',
      executionId: 'exec_consumer_1',
      reason: 'Cancelled in test',
      requestedBy: 'user_consumer_1',
      createdAt: new Date().toISOString(),
    };

    const result = await consumer.processJob({
      id: 'job_bullmq_cancel',
      data: cancelData,
    });

    expect(result).toBe(true);
    const updated = executionStore.getExecution('exec_consumer_1');
    expect(updated?.status).toBe('CANCELLED');
  });
});
