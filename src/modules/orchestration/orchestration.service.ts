import { config } from '../../config/env.js';
import type { CreateAgentCommand } from '../../schemas/command.schema.js';
import type { ExecutionRecord } from '../../interfaces/execution.interface.js';
import { executionStore } from '../execution-manager/execution.store.js';
import { admissionController } from '../execution-manager/admission.controller.js';
import { credentialsService } from '../credentials/credentials.service.js';
import { JobBuilder } from '../provisioning/job-builder.js';
import { kubernetesService } from '../kubernetes/k8s.service.js';
import { monitoringPublisher } from '../monitoring/monitoring.publisher.js';
import { logger } from '../../utils/logger.js';
import { AppError } from '../../utils/errors.js';

export class OrchestrationService {
  /**
   * Process an incoming CREATE_AGENT command
   */
  public async handleCreateAgent(command: CreateAgentCommand): Promise<ExecutionRecord> {
    const log = logger.child({
      executionId: command.executionId,
      agentId: command.agentId,
      commandId: command.commandId,
      correlationId: command.correlationId,
    });

    log.info('Orchestrator received CREATE_AGENT command');

    // 1. Idempotency Check
    const existing = executionStore.getExecution(command.executionId);
    if (existing) {
      log.warn({ status: existing.status }, 'Execution already exists in store; returning existing record');
      return existing;
    }

    // 2. Admission Control (Concurrency check)
    const admission = admissionController.evaluate(command.executionId);
    if (!admission.admitted) {
      log.warn({ reason: admission.reason }, 'Execution rejected by admission controller (concurrency limit)');
      throw new AppError('RESOURCE_LIMIT_EXCEEDED', admission.reason || 'Concurrency limit reached', 429);
    }

    // 3. Register execution in store
    const record = executionStore.registerExecution(command);

    // 4. Publish initial lifecycle events
    await monitoringPublisher.emitLifecycleEvent(
      'AGENT_CREATED',
      command.agentId,
      command.executionId,
      command.correlationId,
      'Agent execution created in AOL',
      { commandId: command.commandId },
      'info',
      {
        projectId: command.projectId,
        taskId: command.task.type,
        repositoryId: command.repository.repositoryId,
        installationId: command.repository.installationId,
      }
    );

    await monitoringPublisher.emitLifecycleEvent(
      'AGENT_QUEUED',
      command.agentId,
      command.executionId,
      command.correlationId,
      'Agent execution queued for provisioning',
      {},
      'info',
      {
        projectId: command.projectId,
        taskId: command.task.type,
        repositoryId: command.repository.repositoryId,
        installationId: command.repository.installationId,
      }
    );

    // 5. Begin provisioning in background or synchronously
    // In our architecture, we advance provisioning and start monitoring
    this.executeProvisioning(record, command).catch((err) => {
      log.error({ err }, 'Background execution provisioning failed');
    });

    return record;
  }

  /**
   * Execute provisioning workflow for an agent
   */
  private async executeProvisioning(
    record: ExecutionRecord,
    command: CreateAgentCommand
  ): Promise<void> {
    const log = logger.child({
      executionId: record.executionId,
      agentId: record.agentId,
    });

    try {
      // Transition to PROVISIONING
      executionStore.updateStatus(record.executionId, 'PROVISIONING');
      await monitoringPublisher.emitLifecycleEvent(
        'AGENT_PROVISIONING',
        record.agentId,
        record.executionId,
        record.correlationId,
        'Starting isolated environment provisioning',
        {},
        'info'
      );

      // Step A: Request installation credentials from Core Backend
      let installationToken: string | undefined;
      try {
        const creds = await credentialsService.getInstallationToken({
          installationId: command.repository.installationId,
          repositoryId: command.repository.repositoryId,
          executionId: command.executionId,
        });
        installationToken = creds.token;
      } catch (credErr) {
        log.error({ credErr }, 'Credential retrieval failure');
        await monitoringPublisher.emitLifecycleEvent(
          'CREDENTIAL_RETRIEVAL_FAILED',
          record.agentId,
          record.executionId,
          record.correlationId,
          `Failed to obtain repository credentials: ${(credErr as Error).message}`,
          { error: (credErr as Error).message },
          'error'
        );
        executionStore.updateStatus(record.executionId, 'FAILED', {
          failureReason: 'Credential retrieval failed',
          failureCode: 'CREDENTIAL_RETRIEVAL_FAILED',
        });
        return;
      }

      // Step B: Build Job & Secret specifications
      const { jobOptions, secretData, secretName } = JobBuilder.buildJobOptions(
        command,
        installationToken
      );

      // Step C: Create Kubernetes Secret if token present
      if (secretData && secretName) {
        await kubernetesService.createSecret(config.KUBERNETES_NAMESPACE, secretName, secretData);
        executionStore.updateStatus(record.executionId, 'PROVISIONING', {
          secretName,
        });
      }

      // Step D: Create Kubernetes Job
      await kubernetesService.createJob(jobOptions);
      executionStore.updateStatus(record.executionId, 'STARTING', {
        kubernetesJobName: jobOptions.jobName,
      });

      await monitoringPublisher.emitLifecycleEvent(
        'AGENT_STARTING',
        record.agentId,
        record.executionId,
        record.correlationId,
        `Kubernetes Job ${jobOptions.jobName} submitted and starting`,
        { jobName: jobOptions.jobName },
        'info'
      );

      // Step E: Begin workload lifecycle monitor loop
      this.monitorWorkload(record.executionId, jobOptions.jobName, jobOptions.timeoutSeconds);
    } catch (error) {
      log.error({ error }, 'Provisioning failed');
      executionStore.updateStatus(record.executionId, 'FAILED', {
        failureReason: (error as Error).message,
        failureCode: 'JOB_CREATION_FAILED',
      });
      await monitoringPublisher.emitLifecycleEvent(
        'AGENT_FAILED',
        record.agentId,
        record.executionId,
        record.correlationId,
        `Execution failed during provisioning: ${(error as Error).message}`,
        { error: (error as Error).message },
        'error'
      );
    }
  }

  /**
   * Monitor Kubernetes Job and Pod lifecycle until completion, timeout or failure
   */
  public async monitorWorkload(
    executionId: string,
    jobName: string,
    timeoutSeconds: number
  ): Promise<void> {
    const log = logger.child({ executionId, jobName });
    const startTime = Date.now();
    const timeoutMs = timeoutSeconds * 1000;
    const pollIntervalMs = 2000;

    let hasStartedRunning = false;

    const interval = setInterval(async () => {
      const exec = executionStore.getExecution(executionId);
      if (!exec || ['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(exec.status)) {
        clearInterval(interval);
        return;
      }

      // Check timeout
      const elapsed = Date.now() - startTime;
      if (elapsed > timeoutMs) {
        clearInterval(interval);
        log.warn(`Execution timed out after ${timeoutSeconds}s`);
        await this.handleTimeout(executionId, jobName);
        return;
      }

      try {
        // Find pod for job
        const pods = await kubernetesService.listPodsForJob(config.KUBERNETES_NAMESPACE, jobName);
        if (pods.length === 0) {
          return;
        }

        const pod = pods[0];
        const podName = pod.metadata?.name;
        if (!podName) return;

        const podStatus = await kubernetesService.getPodStatus(config.KUBERNETES_NAMESPACE, podName);
        if (!podStatus) return;

        // Transition from STARTING to RUNNING
        if (podStatus.phase === 'Running' && !hasStartedRunning) {
          hasStartedRunning = true;
          executionStore.updateStatus(executionId, 'RUNNING', {
            kubernetesPodName: podName,
          });
          await monitoringPublisher.emitLifecycleEvent(
            'AGENT_STARTED',
            exec.agentId,
            executionId,
            exec.correlationId,
            'Agent Worker container is active and running',
            { podName },
            'info'
          );
        }

        // Check if Pod completed (Succeeded or Failed)
        if (podStatus.phase === 'Succeeded') {
          clearInterval(interval);
          log.info('Agent Job completed successfully');
          await this.handleSuccess(executionId, jobName, podName);
        } else if (podStatus.phase === 'Failed') {
          clearInterval(interval);
          log.warn({ podStatus }, 'Agent Job failed');
          await this.handleFailure(
            executionId,
            jobName,
            podName,
            podStatus.reason || 'Pod failed',
            podStatus.message || 'Container exited with failure status'
          );
        }
      } catch (err) {
        log.warn({ err }, 'Error during workload monitoring poll');
      }
    }, pollIntervalMs);
  }

  /**
   * Handle successful execution
   */
  private async handleSuccess(
    executionId: string,
    _jobName: string,
    podName?: string
  ): Promise<void> {
    const exec = executionStore.getExecution(executionId);
    if (!exec) return;

    // Collect pod logs
    let logs = '';
    if (podName) {
      logs = await kubernetesService.getPodLogs(config.KUBERNETES_NAMESPACE, podName);
    }

    executionStore.updateStatus(executionId, 'COMPLETED');

    await monitoringPublisher.emitLifecycleEvent(
      'AGENT_COMPLETED',
      exec.agentId,
      executionId,
      exec.correlationId,
      'Agent execution completed successfully',
      { logsSummary: logs.slice(-500) },
      'info'
    );

    // Clean up temporary secret
    if (exec.secretName) {
      await kubernetesService.deleteSecret(config.KUBERNETES_NAMESPACE, exec.secretName);
    }
  }

  /**
   * Handle failed execution
   */
  private async handleFailure(
    executionId: string,
    _jobName: string,
    podName?: string,
    reason?: string,
    message?: string
  ): Promise<void> {
    const exec = executionStore.getExecution(executionId);
    if (!exec) return;

    let logs = '';
    if (podName) {
      logs = await kubernetesService.getPodLogs(config.KUBERNETES_NAMESPACE, podName, 50);
    }

    executionStore.updateStatus(executionId, 'FAILED', {
      failureReason: message || reason || 'Workload failed',
      failureCode: 'CODING_AGENT_FAILED',
    });

    await monitoringPublisher.emitLifecycleEvent(
      'AGENT_FAILED',
      exec.agentId,
      executionId,
      exec.correlationId,
      `Agent execution failed: ${message || reason}`,
      { reason, message, logsSnippet: logs.slice(-500) },
      'error'
    );

    // Clean up temporary secret
    if (exec.secretName) {
      await kubernetesService.deleteSecret(config.KUBERNETES_NAMESPACE, exec.secretName);
    }
  }

  /**
   * Handle execution timeout
   */
  private async handleTimeout(executionId: string, jobName: string): Promise<void> {
    const exec = executionStore.getExecution(executionId);
    if (!exec) return;

    // Terminate Job
    await kubernetesService.deleteJob(config.KUBERNETES_NAMESPACE, jobName, 5);

    // Clean up Secret
    if (exec.secretName) {
      await kubernetesService.deleteSecret(config.KUBERNETES_NAMESPACE, exec.secretName);
    }

    executionStore.updateStatus(executionId, 'TIMED_OUT', {
      failureReason: `Execution exceeded maximum duration of ${exec.timeoutSeconds}s`,
      failureCode: 'EXECUTION_TIMEOUT',
    });

    await monitoringPublisher.emitLifecycleEvent(
      'EXECUTION_TIMEOUT',
      exec.agentId,
      executionId,
      exec.correlationId,
      `Agent execution timed out after ${exec.timeoutSeconds}s`,
      { timeoutSeconds: exec.timeoutSeconds },
      'error'
    );

    await monitoringPublisher.emitLifecycleEvent(
      'AGENT_TIMED_OUT',
      exec.agentId,
      executionId,
      exec.correlationId,
      'Agent execution terminated due to timeout',
      { timeoutSeconds: exec.timeoutSeconds },
      'error'
    );
  }
}

export const orchestrationService = new OrchestrationService();
