import { describe, it, expect } from 'vitest';
import {
  AgentCommandSchema,
  CreateAgentCommandSchema,
  CancelAgentCommandSchema,
} from '../../src/schemas/command.schema.js';

describe('Command Schema Validation', () => {
  const validCreatePayload = {
    schemaVersion: 1,
    commandId: 'cmd_123',
    correlationId: 'corr_123',
    commandType: 'CREATE_AGENT' as const,
    agentId: 'agent_123',
    executionId: 'exec_123',
    projectId: 'project_123',
    requestedBy: 'user_123',
    repository: {
      repositoryId: 'repo_123',
      owner: 'example',
      name: 'example-repo',
      fullName: 'example/example-repo',
      defaultBranch: 'main',
      installationId: 12345,
    },
    task: {
      type: 'GITHUB_ISSUE' as const,
      issueNumber: 42,
      description: 'Fix the reported bug in authentication',
    },
    git: {
      baseBranch: 'main',
      targetBranch: 'swarmdev/agent-123',
    },
    agentConfig: {
      provider: 'mock',
      model: 'gpt-4o',
    },
    execution: {
      timeoutSeconds: 1800,
      cpuRequest: '250m',
      cpuLimit: '1',
      memoryRequest: '512Mi',
      memoryLimit: '2Gi',
    },
    createdAt: new Date().toISOString(),
  };

  it('validates a well-formed CREATE_AGENT command', () => {
    const result = CreateAgentCommandSchema.safeParse(validCreatePayload);
    expect(result.success).toBe(true);
  });

  it('validates a command through the discriminated union AgentCommandSchema', () => {
    const result = AgentCommandSchema.safeParse(validCreatePayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.commandType).toBe('CREATE_AGENT');
    }
  });

  it('rejects a CREATE_AGENT command with missing repository owner', () => {
    const invalid = {
      ...validCreatePayload,
      repository: {
        ...validCreatePayload.repository,
        owner: '',
      },
    };
    const result = CreateAgentCommandSchema.safeParse(invalid);
    expect(result.success).toBe(false);
  });

  it('validates a well-formed CANCEL_AGENT command', () => {
    const cancelPayload = {
      schemaVersion: 1,
      commandId: 'cmd_cancel_456',
      correlationId: 'corr_123',
      commandType: 'CANCEL_AGENT' as const,
      agentId: 'agent_123',
      executionId: 'exec_123',
      reason: 'User cancelled execution from dashboard',
      requestedBy: 'user_123',
      createdAt: new Date().toISOString(),
    };

    const result = CancelAgentCommandSchema.safeParse(cancelPayload);
    expect(result.success).toBe(true);

    const unionResult = AgentCommandSchema.safeParse(cancelPayload);
    expect(unionResult.success).toBe(true);
  });

  it('rejects an unsupported command type', () => {
    const unknownCommand = {
      ...validCreatePayload,
      commandType: 'UNKNOWN_COMMAND',
    };
    const result = AgentCommandSchema.safeParse(unknownCommand);
    expect(result.success).toBe(false);
  });
});
