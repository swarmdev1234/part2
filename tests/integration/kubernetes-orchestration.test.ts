import { describe, it, expect, beforeEach } from 'vitest';
import { orchestrationService } from '../../src/modules/orchestration/orchestration.service.js';
import { executionStore } from '../../src/modules/execution-manager/execution.store.js';
import { kubernetesService } from '../../src/modules/kubernetes/k8s.service.js';
import type { CreateAgentCommand } from '../../src/schemas/command.schema.js';

describe('Kubernetes Orchestration Flow', () => {
  const testCommand: CreateAgentCommand = {
    schemaVersion: 1,
    commandId: 'cmd_orch_1',
    correlationId: 'corr_orch_1',
    commandType: 'CREATE_AGENT',
    agentId: 'agent_orch_1',
    executionId: 'exec_orch_1',
    projectId: 'proj_orch_1',
    requestedBy: 'user_orch_1',
    repository: {
      repositoryId: 'repo_orch_1',
      owner: 'example',
      name: 'orch-repo',
      fullName: 'example/orch-repo',
      defaultBranch: 'main',
      installationId: 7766,
    },
    task: {
      type: 'GITHUB_ISSUE',
      issueNumber: 50,
      description: 'Orchestration integration test',
    },
    git: {
      baseBranch: 'main',
      targetBranch: 'swarmdev/agent-orch-1',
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
  });

  it('orchestrates Job creation and handles completion', async () => {
    const record = await orchestrationService.handleCreateAgent(testCommand);
    expect(record).toBeDefined();
    expect(record.executionId).toBe('exec_orch_1');

    // Wait a brief tick for async provisioning to create job in mock service
    await new Promise((r) => setTimeout(r, 600));

    const mockK8s = kubernetesService.getMockService();
    const job = await mockK8s.getJob('swarmdev-agents', 'swarmdev-agent-exec-orch-1');
    expect(job).toBeDefined();

    // Verify Pod was created for job
    const pods = await mockK8s.listPodsForJob('swarmdev-agents', 'swarmdev-agent-exec-orch-1');
    expect(pods.length).toBeGreaterThan(0);
    expect(pods[0].metadata?.labels?.['job-name']).toBe('swarmdev-agent-exec-orch-1');
  });

  it('enforces idempotency when duplicate CREATE_AGENT command is received', async () => {
    const first = await orchestrationService.handleCreateAgent(testCommand);
    const second = await orchestrationService.handleCreateAgent(testCommand);

    expect(first.executionId).toBe(second.executionId);
    expect(executionStore.listExecutions().length).toBe(1);
  });
});
