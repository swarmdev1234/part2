import type { CreateAgentCommand } from '../schemas/command.schema.js';
import type { AgentExecutionResult } from '../schemas/result.schema.js';

export type ExecutionLifecycleState =
  | 'CREATED'
  | 'QUEUED'
  | 'PROVISIONING'
  | 'STARTING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'TIMED_OUT';

export interface ExecutionRecord {
  executionId: string;
  agentId: string;
  commandId: string;
  correlationId: string;
  projectId: string;
  requestedBy: string;
  command: CreateAgentCommand;
  status: ExecutionLifecycleState;
  kubernetesJobName?: string;
  kubernetesPodName?: string;
  secretName?: string;
  queuedAt: string;
  provisioningStartedAt?: string;
  startedAt?: string;
  completedAt?: string;
  timeoutSeconds: number;
  failureReason?: string;
  failureCode?: string;
  result?: AgentExecutionResult;
  lastHeartbeatAt?: string;
}

export interface ExecutionFilter {
  status?: ExecutionLifecycleState;
  agentId?: string;
  projectId?: string;
}
