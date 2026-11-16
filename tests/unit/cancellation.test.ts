import { describe, it, expect, beforeEach } from 'vitest';
import { CancellationService } from '../../src/modules/cancellation/cancellation.service.js';
import { ExecutionStore } from '../../src/modules/execution-manager/execution.store.js';
import type { CreateAgentCommand } from '../../src/schemas/command.schema.js';

describe('Cancellation Service', () => {
  let cancellationService: CancellationService;
  let testStore: ExecutionStore;

  const createMockCommand = (id: string): CreateAgentCommand => ({
    schemaVersion: 1,
    commandId: `cmd_${id}`,
    correlationId: `corr_${id}`,
    commandType: 'CREATE_AGENT',
    agentId: `agent_${id}`,
    executionId: `exec_${id}`,
    projectId: `proj_${id}`,
    requestedBy: `user_${id}`,
    repository: {
      repositoryId: `repo_${id}`,
      owner: 'org',
      name: 'repo',
      fullName: 'org/repo',
      defaultBranch: 'main',
      installationId: 100,
    },
    task: {
      type: 'GITHUB_ISSUE',
      issueNumber: 1,
      description: 'Fix issue',
    },
    git: {
      baseBranch: 'main',
      targetBranch: `swarmdev/agent-${id}`,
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
  });

  beforeEach(() => {
    testStore = new ExecutionStore();
    cancellationService = new CancellationService(testStore);
  });

  it('cancels an active execution and marks status as CANCELLED', async () => {
    const cmd = createMockCommand('cancel_1');
    testStore.registerExecution(cmd);
    testStore.updateStatus('exec_cancel_1', 'PROVISIONING');
    testStore.updateStatus('exec_cancel_1', 'STARTING');
    testStore.updateStatus('exec_cancel_1', 'RUNNING', {
      kubernetesJobName: 'swarmdev-agent-exec-cancel-1',
      secretName: 'swarmdev-secret-exec-cancel-1',
    });

    const success = await cancellationService.cancelExecution({
      schemaVersion: 1,
      commandId: 'cancel_cmd_1',
      correlationId: 'corr_cancel_1',
      commandType: 'CANCEL_AGENT',
      agentId: 'agent_cancel_1',
      executionId: 'exec_cancel_1',
      reason: 'Cancelled by user',
      requestedBy: 'user_cancel_1',
      createdAt: new Date().toISOString(),
    });

    expect(success).toBe(true);
    const updated = testStore.getExecution('exec_cancel_1');
    expect(updated?.status).toBe('CANCELLED');
    expect(updated?.failureReason).toBe('Cancelled by user');
  });

  it('returns true as no-op when execution is already terminal', async () => {
    const cmd = createMockCommand('cancel_2');
    testStore.registerExecution(cmd);
    testStore.updateStatus('exec_cancel_2', 'PROVISIONING');
    testStore.updateStatus('exec_cancel_2', 'STARTING');
    testStore.updateStatus('exec_cancel_2', 'RUNNING');
    testStore.updateStatus('exec_cancel_2', 'COMPLETED');

    const success = await cancellationService.cancelExecution({
      schemaVersion: 1,
      commandId: 'cancel_cmd_2',
      correlationId: 'corr_cancel_2',
      commandType: 'CANCEL_AGENT',
      agentId: 'agent_cancel_2',
      executionId: 'exec_cancel_2',
      reason: 'Cancelled late',
      requestedBy: 'user_cancel_2',
      createdAt: new Date().toISOString(),
    });

    expect(success).toBe(true);
    const exec = testStore.getExecution('exec_cancel_2');
    expect(exec?.status).toBe('COMPLETED');
  });

  it('returns false when execution does not exist', async () => {
    const success = await cancellationService.cancelExecution({
      schemaVersion: 1,
      commandId: 'cancel_cmd_3',
      correlationId: 'corr_none',
      commandType: 'CANCEL_AGENT',
      agentId: 'agent_none',
      executionId: 'exec_nonexistent',
      reason: 'Not found',
      requestedBy: 'user_cancel_3',
      createdAt: new Date().toISOString(),
    });

    expect(success).toBe(false);
  });
});
