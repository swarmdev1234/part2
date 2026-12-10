import type { ExecutionRecord, ExecutionLifecycleState, ExecutionFilter } from '../../interfaces/execution.interface.js';
import type { CreateAgentCommand } from '../../schemas/command.schema.js';
import { LifecycleService } from '../lifecycle/lifecycle.service.js';
import { logger } from '../../utils/logger.js';

export class ExecutionStore {
  private executions: Map<string, ExecutionRecord> = new Map();
  private commandToExecution: Map<string, string> = new Map();
  private agentToExecution: Map<string, string> = new Map();

  /**
   * Register a new execution from a command
   */
  public registerExecution(command: CreateAgentCommand): ExecutionRecord {
    // Check if command already processed
    const existingExecId = this.commandToExecution.get(command.commandId);
    if (existingExecId && this.executions.has(existingExecId)) {
      return this.executions.get(existingExecId)!;
    }

    const record: ExecutionRecord = {
      executionId: command.executionId,
      agentId: command.agentId,
      commandId: command.commandId,
      correlationId: command.correlationId,
      projectId: command.projectId,
      requestedBy: command.requestedBy,
      command,
      status: 'QUEUED',
      queuedAt: new Date().toISOString(),
      timeoutSeconds: command.execution?.timeoutSeconds || 1800,
    };

    this.executions.set(command.executionId, record);
    this.commandToExecution.set(command.commandId, command.executionId);
    this.agentToExecution.set(command.agentId, command.executionId);

    logger.info(
      {
        executionId: command.executionId,
        agentId: command.agentId,
        commandId: command.commandId,
      },
      'Execution registered in store'
    );

    return record;
  }

  /**
   * Update lifecycle state with transition validation
   */
  public updateStatus(
    executionId: string,
    targetState: ExecutionLifecycleState,
    extraUpdates: Partial<ExecutionRecord> = {}
  ): ExecutionRecord | null {
    const record = this.executions.get(executionId);
    if (!record) {
      logger.warn({ executionId, targetState }, 'Execution not found for status update');
      return null;
    }

    if (!LifecycleService.validateTransition(executionId, record.status, targetState)) {
      return record;
    }

    const previousState = record.status;
    record.status = targetState;

    if (targetState === 'PROVISIONING' && !record.provisioningStartedAt) {
      record.provisioningStartedAt = new Date().toISOString();
    }
    if (targetState === 'RUNNING' && !record.startedAt) {
      record.startedAt = new Date().toISOString();
    }
    if (LifecycleService.isTerminal(targetState) && !record.completedAt) {
      record.completedAt = new Date().toISOString();
    }

    Object.assign(record, extraUpdates);
    this.executions.set(executionId, record);

    logger.info(
      {
        executionId,
        agentId: record.agentId,
        projectId: record.projectId,
        issueNumber: record.command.task.issueNumber,
        previousState,
        status: targetState,
        podName: record.kubernetesPodName,
        jobName: record.kubernetesJobName,
        failureCode: record.failureCode,
      },
      `Execution ${executionId} transitioned: ${previousState} -> ${targetState}`
    );

    return record;
  }

  /**
   * Get execution by ID
   */
  public getExecution(executionId: string): ExecutionRecord | undefined {
    return this.executions.get(executionId);
  }

  /**
   * Get execution by Agent ID
   */
  public getExecutionByAgentId(agentId: string): ExecutionRecord | undefined {
    const execId = this.agentToExecution.get(agentId);
    return execId ? this.executions.get(execId) : undefined;
  }

  /**
   * Get execution by Command ID
   */
  public getExecutionByCommandId(commandId: string): ExecutionRecord | undefined {
    const execId = this.commandToExecution.get(commandId);
    return execId ? this.executions.get(execId) : undefined;
  }

  /**
   * Count active executions
   */
  public getActiveCount(): number {
    let count = 0;
    for (const record of this.executions.values()) {
      if (LifecycleService.isActive(record.status)) {
        count++;
      }
    }
    return count;
  }

  /**
   * List executions with optional filters
   */
  public listExecutions(filter?: ExecutionFilter): ExecutionRecord[] {
    const all = Array.from(this.executions.values());
    if (!filter) return all;

    return all.filter((item) => {
      if (filter.status && item.status !== filter.status) return false;
      if (filter.agentId && item.agentId !== filter.agentId) return false;
      if (filter.projectId && item.projectId !== filter.projectId) return false;
      return true;
    });
  }

  /**
   * Clear all (useful for tests)
   */
  public clear(): void {
    this.executions.clear();
    this.commandToExecution.clear();
    this.agentToExecution.clear();
  }
}

export const executionStore = new ExecutionStore();
