import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify';
import { executionStore } from '../execution-manager/execution.store.js';
import { cancellationService } from '../cancellation/cancellation.service.js';
import { kubernetesService } from '../kubernetes/k8s.service.js';
import { config } from '../../config/env.js';

interface ExecutionParams {
  executionId: string;
}

interface CancelBody {
  reason?: string;
  requestedBy?: string;
}

export const executionRoutes: FastifyPluginAsync = async (fastify) => {
  // List all executions
  fastify.get('/internal/v1/executions', async (request: FastifyRequest, reply: FastifyReply) => {
    const query = request.query as Record<string, string>;
    const executions = executionStore.listExecutions({
      status: query.status as any,
      agentId: query.agentId,
      projectId: query.projectId,
    });

    return reply.send({
      count: executions.length,
      executions,
    });
  });

  // Get single execution details
  fastify.get(
    '/internal/v1/executions/:executionId',
    async (request: FastifyRequest<{ Params: ExecutionParams }>, reply: FastifyReply) => {
      const { executionId } = request.params;
      const execution = executionStore.getExecution(executionId);

      if (!execution) {
        return reply.status(404).send({
          error: 'NOT_FOUND',
          message: `Execution ${executionId} not found`,
        });
      }

      return reply.send(execution);
    }
  );

  // Cancel execution
  fastify.post(
    '/internal/v1/executions/:executionId/cancel',
    async (
      request: FastifyRequest<{ Params: ExecutionParams; Body: CancelBody }>,
      reply: FastifyReply
    ) => {
      const { executionId } = request.params;
      const execution = executionStore.getExecution(executionId);

      if (!execution) {
        return reply.status(404).send({
          error: 'NOT_FOUND',
          message: `Execution ${executionId} not found`,
        });
      }

      const body = request.body || {};
      const success = await cancellationService.cancelExecution({
        schemaVersion: 1,
        commandId: `cancel_${Date.now()}`,
        correlationId: execution.correlationId,
        commandType: 'CANCEL_AGENT',
        agentId: execution.agentId,
        executionId,
        reason: body.reason || 'Cancelled via internal API',
        requestedBy: body.requestedBy || 'internal_operator',
        createdAt: new Date().toISOString(),
      });

      return reply.send({
        success,
        executionId,
        status: 'CANCELLED',
      });
    }
  );

  // Get execution logs from Pod
  fastify.get(
    '/internal/v1/executions/:executionId/logs',
    async (
      request: FastifyRequest<{ Params: ExecutionParams; Querystring: { tailLines?: string } }>,
      reply: FastifyReply
    ) => {
      const { executionId } = request.params;
      const execution = executionStore.getExecution(executionId);

      if (!execution) {
        return reply.status(404).send({
          error: 'NOT_FOUND',
          message: `Execution ${executionId} not found`,
        });
      }

      const tailLines = request.query.tailLines ? parseInt(request.query.tailLines, 10) : 200;

      let logs = '';
      if (execution.kubernetesPodName) {
        logs = await kubernetesService.getPodLogs(
          config.KUBERNETES_NAMESPACE,
          execution.kubernetesPodName,
          tailLines
        );
      } else if (execution.kubernetesJobName) {
        const pods = await kubernetesService.listPodsForJob(
          config.KUBERNETES_NAMESPACE,
          execution.kubernetesJobName
        );
        if (pods.length > 0 && pods[0].metadata?.name) {
          logs = await kubernetesService.getPodLogs(
            config.KUBERNETES_NAMESPACE,
            pods[0].metadata.name,
            tailLines
          );
        }
      }

      return reply.send({
        executionId,
        podName: execution.kubernetesPodName,
        tailLines,
        logs,
      });
    }
  );
};
