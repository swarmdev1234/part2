import { describe, it, expect } from 'vitest';
import { JobBuilder } from '../../src/modules/provisioning/job-builder.js';
import { config } from '../../src/config/env.js';
import { sanitizeKubernetesName } from '../../src/utils/k8s-sanitize.js';
import type { CreateAgentCommand } from '../../src/schemas/command.schema.js';

describe('JobBuilder and Kubernetes Sanitization', () => {
  const sampleCommand: CreateAgentCommand = {
    schemaVersion: 1,
    commandId: 'cmd_abc_123',
    correlationId: 'corr_xyz',
    commandType: 'CREATE_AGENT',
    agentId: 'agent_test_456',
    executionId: 'exec_789_test',
    projectId: 'proj_1',
    requestedBy: 'user_dev',
    repository: {
      repositoryId: 'repo_1',
      owner: 'my-org',
      name: 'service-repo',
      fullName: 'my-org/service-repo',
      defaultBranch: 'main',
      installationId: 9988,
    },
    task: {
      type: 'GITHUB_ISSUE',
      issueNumber: 15,
      description: 'Implement new healthcheck endpoint',
    },
    git: {
      baseBranch: 'main',
      targetBranch: 'swarmdev/agent-456',
    },
    agentConfig: {
      provider: 'mock',
      model: 'gpt-4o',
    },
    execution: {
      timeoutSeconds: 1200,
      cpuRequest: '250m',
      cpuLimit: '1',
      memoryRequest: '512Mi',
      memoryLimit: '2Gi',
    },
    createdAt: new Date().toISOString(),
  };

  it('sanitizes names to valid Kubernetes DNS-1123 compliant formats', () => {
    const rawName = 'Exec_123-ABC_Special!@#';
    const sanitized = sanitizeKubernetesName('swarmdev-agent', rawName);
    expect(sanitized).toMatch(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/);
    expect(sanitized.length).toBeLessThanOrEqual(63);
  });

  it('builds valid JobProvisionOptions from a command', () => {
    const token = 'ghs_test_token_12345';
    const { jobOptions, secretData, secretName } = JobBuilder.buildJobOptions(sampleCommand, token);

    expect(jobOptions.jobName).toBe('swarmdev-agent-exec-789-test');
    expect(jobOptions.timeoutSeconds).toBe(1200);
    expect(jobOptions.cpuLimit).toBe('1');
    expect(jobOptions.memoryLimit).toBe('2Gi');
    expect(jobOptions.env.AGENT_ID).toBe('agent_test_456');
    expect(jobOptions.env.EXECUTION_ID).toBe('exec_789_test');
    expect(jobOptions.env.REPO_OWNER).toBe('my-org');

    expect(secretName).toBe('swarmdev-secret-exec-789-test');
    expect(secretData).toBeDefined();
    expect(secretData?.GITHUB_INSTALLATION_TOKEN).toBe(token);
  });

  it('rejects executions with timeouts exceeding platform limits', () => {
    const oversizedCommand: CreateAgentCommand = {
      ...sampleCommand,
      execution: {
        ...sampleCommand.execution,
        timeoutSeconds: 7200, // Exceeds default max of 3600
      },
    };

    expect(() => JobBuilder.buildJobOptions(oversizedCommand)).toThrow(
      /exceeds platform maximum/
    );
  });

  it('includes MODEL_API_KEY in secretData when configured', () => {
    const prevModelKey = config.MODEL_API_KEY;
    const prevGeminiKey = config.GEMINI_API_KEY;
    try {
      config.MODEL_API_KEY = 'test-model-api-key';
      config.GEMINI_API_KEY = '';
      const { secretData, secretName } = JobBuilder.buildJobOptions(sampleCommand);

      expect(secretName).toBe('swarmdev-secret-exec-789-test');
      expect(secretData?.MODEL_API_KEY).toBe('test-model-api-key');
    } finally {
      config.MODEL_API_KEY = prevModelKey;
      config.GEMINI_API_KEY = prevGeminiKey;
    }
  });

  it('falls back to configured provider and model when command sends configurable placeholders', () => {
    const prevProvider = config.CODING_AGENT_PROVIDER;
    const prevModel = config.CODING_AGENT_DEFAULT_MODEL;
    try {
      config.CODING_AGENT_PROVIDER = 'gemini';
      config.CODING_AGENT_DEFAULT_MODEL = 'gemini-3.5-flash-lite';

      const configurableCmd: CreateAgentCommand = {
        ...sampleCommand,
        agentConfig: {
          provider: 'configurable',
          model: 'configurable',
        },
      };

      const { jobOptions } = JobBuilder.buildJobOptions(configurableCmd);
      expect(jobOptions.env.CODING_AGENT_PROVIDER).toBe('gemini');
      expect(jobOptions.env.CODING_AGENT_MODEL).toBe('gemini-3.5-flash-lite');
    } finally {
      config.CODING_AGENT_PROVIDER = prevProvider;
      config.CODING_AGENT_DEFAULT_MODEL = prevModel;
    }
  });
});
