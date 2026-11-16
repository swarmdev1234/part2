import type { CancelAgentCommand } from '../../schemas/command.schema.js';
import { executionStore, ExecutionStore } from '../execution-manager/execution.store.js';
import { kubernetesService } from '../kubernetes/k8s.service.js';
import { monitoringPublisher } from '../monitoring/monitoring.publisher.js';
import { config } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { ExecutionCancelledError } from '../../utils/errors.js';

export class CancellationService {
  private store: ExecutionStore;

  constructor(store: ExecutionStore = executionStore) {
    this.store = store;
  }

  /**
   * Cancel an active agent execution
   */
  public async cancelExecution(command: CancelAgentCommand): Promise<boolean> {
    const log = logger.child({
      executionId: command.executionId,
      agentId: command.agentId,
      commandId: command.commandId,
    });

    log.info('Processing execution cancellation request');

    const execution = this.store.getExecution(command.executionId);
    if (!execution) {
      log.warn('Cannot cancel execution: execution not found in store');
      return false;
    }

    if (['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(execution.status)) {
      log.info(`Execution is already in terminal state ${execution.status}; nothing to cancel`);
      return true;
    }

    try {
      // 1. Terminate Kubernetes Job if job was provisioned
      if (execution.kubernetesJobName) {
        log.info(
          { jobName: execution.kubernetesJobName },
          'Terminating Kubernetes Job with grace period'
        );
        await kubernetesService.deleteJob(
          config.KUBERNETES_NAMESPACE,
          execution.kubernetesJobName,
          10 // 10 seconds grace period for graceful worker cleanup
        );
      }

      // 2. Remove temporary Secret if provisioned
      if (execution.secretName) {
        log.info({ secretName: execution.secretName }, 'Removing temporary Kubernetes Secret');
        await kubernetesService.deleteSecret(config.KUBERNETES_NAMESPACE, execution.secretName);
      }

      // 3. Update execution state to CANCELLED
      this.store.updateStatus(command.executionId, 'CANCELLED', {
        failureReason: command.reason || 'Cancelled by user',
      });

      // 4. Publish AGENT_CANCELLED event to Monitoring
      await monitoringPublisher.emitLifecycleEvent(
        'AGENT_CANCELLED',
        command.agentId,
        command.executionId,
        command.correlationId,
        `Agent execution was cancelled: ${command.reason}`,
        { reason: command.reason, requestedBy: command.requestedBy },
        'warn',
        {
          projectId: execution.projectId,
          taskId: execution.command?.task?.type,
          repositoryId: execution.command?.repository?.repositoryId,
          installationId: execution.command?.repository?.installationId,
        }
      );

      log.info('Execution cancelled successfully');
      return true;
    } catch (error) {
      log.error({ error }, 'Error during execution cancellation');
      throw new ExecutionCancelledError(
        `Failed to cleanly cancel execution: ${(error as Error).message}`,
        error
      );
    }
  }
}

export const cancellationService = new CancellationService();
