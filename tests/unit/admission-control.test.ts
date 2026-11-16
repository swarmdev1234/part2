import { describe, it, expect, beforeEach } from 'vitest';
import { AdmissionController } from '../../src/modules/execution-manager/admission.controller.js';
import { ExecutionStore } from '../../src/modules/execution-manager/execution.store.js';
import type { CreateAgentCommand } from '../../src/schemas/command.schema.js';

describe('Admission Controller & Concurrency', () => {
  let controller: AdmissionController;
  let testStore: ExecutionStore;

  const mockCommand: CreateAgentCommand = {
    schemaVersion: 1,
    commandId: 'cmd_1',
    correlationId: 'corr_1',
    commandType: 'CREATE_AGENT',
    agentId: 'agent_1',
    executionId: 'exec_1',
    projectId: 'proj_1',
    requestedBy: 'user_1',
    repository: {
      repositoryId: 'repo_1',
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
      targetBranch: 'swarmdev/agent-1',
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
    testStore = new ExecutionStore();
    controller = new AdmissionController(1, testStore);
  });

  it('admits execution when concurrency limit is not exceeded', () => {
    const decision = controller.evaluate('exec_1');
    expect(decision.admitted).toBe(true);
    expect(decision.activeCount).toBe(0);
  });

  it('rejects execution when max concurrency is reached', () => {
    // Register and set an execution to RUNNING
    testStore.registerExecution(mockCommand);
    testStore.updateStatus('exec_1', 'PROVISIONING');
    testStore.updateStatus('exec_1', 'STARTING');
    testStore.updateStatus('exec_1', 'RUNNING');

    const decision = controller.evaluate('exec_2');
    expect(decision.admitted).toBe(false);
    expect(decision.activeCount).toBe(1);
    expect(decision.reason).toMatch(/Maximum concurrent executions/);
  });

  it('allows admission again once previous execution completes', () => {
    testStore.registerExecution(mockCommand);
    testStore.updateStatus('exec_1', 'PROVISIONING');
    testStore.updateStatus('exec_1', 'STARTING');
    testStore.updateStatus('exec_1', 'RUNNING');

    // Terminal transition
    testStore.updateStatus('exec_1', 'COMPLETED');

    const decision = controller.evaluate('exec_2');
    expect(decision.admitted).toBe(true);
    expect(decision.activeCount).toBe(0);
  });
});
