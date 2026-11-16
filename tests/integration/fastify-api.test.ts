import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { executionStore } from '../../src/modules/execution-manager/execution.store.js';
import type { CreateAgentCommand } from '../../src/schemas/command.schema.js';

describe('Fastify HTTP API Integration', () => {
  let app: FastifyInstance;

  const mockCommand: CreateAgentCommand = {
    schemaVersion: 1,
    commandId: 'cmd_api_1',
    correlationId: 'corr_api_1',
    commandType: 'CREATE_AGENT',
    agentId: 'agent_api_1',
    executionId: 'exec_api_1',
    projectId: 'proj_api_1',
    requestedBy: 'user_api_1',
    repository: {
      repositoryId: 'repo_api_1',
      owner: 'acme',
      name: 'web-service',
      fullName: 'acme/web-service',
      defaultBranch: 'main',
      installationId: 54321,
    },
    task: {
      type: 'GITHUB_ISSUE',
      issueNumber: 101,
      description: 'API integration testing',
    },
    git: {
      baseBranch: 'main',
      targetBranch: 'swarmdev/agent-api-1',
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

  beforeAll(async () => {
    executionStore.clear();
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health returns 200 OK', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('OK');
    expect(body.service).toBe('swarmdev-aol');
  });

  it('GET /health/live returns 200 UP', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health/live',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('UP');
    expect(body.uptime).toBeGreaterThanOrEqual(0);
  });

  it('GET /health/ready returns 200 READY', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health/ready',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('READY');
    expect(body.checks.kubernetes.status).toBe('UP');
  });

  it('GET /internal/v1/executions returns list of registered executions', async () => {
    executionStore.registerExecution(mockCommand);

    const res = await app.inject({
      method: 'GET',
      url: '/internal/v1/executions',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.count).toBeGreaterThanOrEqual(1);
    expect(body.executions.some((e: any) => e.executionId === 'exec_api_1')).toBe(true);
  });

  it('GET /internal/v1/executions/:executionId returns specific execution', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/internal/v1/executions/exec_api_1',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.executionId).toBe('exec_api_1');
    expect(body.agentId).toBe('agent_api_1');
  });

  it('GET /internal/v1/executions/:executionId returns 404 for unknown execution', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/internal/v1/executions/exec_unknown_999',
    });

    expect(res.statusCode).toBe(404);
  });

  it('POST /internal/v1/executions/:executionId/cancel cancels the execution', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/internal/v1/executions/exec_api_1/cancel',
      payload: {
        reason: 'User cancelled via API test',
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('CANCELLED');

    const updated = executionStore.getExecution('exec_api_1');
    expect(updated?.status).toBe('CANCELLED');
  });
});
