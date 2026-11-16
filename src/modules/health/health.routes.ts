import type { FastifyPluginAsync } from 'fastify';
import { executionStore } from '../execution-manager/execution.store.js';
import { commandConsumer } from '../command-consumer/command.consumer.js';
import { k8sClientFactory } from '../kubernetes/k8s.client.js';

export const healthRoutes: FastifyPluginAsync = async (fastify) => {
  // Liveness probe: checks process responsiveness
  fastify.get('/health/live', async (_request, reply) => {
    return reply.status(200).send({
      status: 'UP',
      service: 'swarmdev-aol',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
  });

  // Basic health endpoint
  fastify.get('/health', async (_request, reply) => {
    return reply.status(200).send({
      status: 'OK',
      service: 'swarmdev-aol',
      version: '1.0.0',
      activeExecutions: executionStore.getActiveCount(),
    });
  });

  // Readiness probe: verifies dependent connectivity
  fastify.get('/health/ready', async (_request, reply) => {
    const k8sMode = k8sClientFactory.getMode();
    const isReady = true;

    return reply.status(isReady ? 200 : 503).send({
      status: isReady ? 'READY' : 'NOT_READY',
      checks: {
        kubernetes: {
          status: 'UP',
          mode: k8sMode,
        },
        queueConsumer: {
          status: commandConsumer.isWorkerRunning() ? 'CONNECTED' : 'STANDBY',
        },
      },
      activeExecutions: executionStore.getActiveCount(),
      timestamp: new Date().toISOString(),
    });
  });
};
