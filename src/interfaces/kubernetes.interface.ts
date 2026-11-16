import type { V1Job, V1Pod } from '@kubernetes/client-node';

export interface JobProvisionOptions {
  jobName: string;
  namespace: string;
  executionId: string;
  agentId: string;
  correlationId: string;
  image: string;
  imagePullPolicy: string;
  serviceAccountName: string;
  ttlSecondsAfterFinished: number;
  cpuRequest: string;
  cpuLimit: string;
  memoryRequest: string;
  memoryLimit: string;
  timeoutSeconds: number;
  env: Record<string, string>;
  secretName?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
}

export interface PodStatusInfo {
  podName: string;
  phase: 'Pending' | 'Running' | 'Succeeded' | 'Failed' | 'Unknown';
  ready: boolean;
  restartCount: number;
  exitCode?: number;
  reason?: string;
  message?: string;
  startedAt?: Date;
  finishedAt?: Date;
}

export interface IKubernetesService {
  initialize(): Promise<void>;
  createSecret(namespace: string, secretName: string, data: Record<string, string>): Promise<void>;
  deleteSecret(namespace: string, secretName: string): Promise<void>;
  createJob(options: JobProvisionOptions): Promise<V1Job>;
  getJob(namespace: string, jobName: string): Promise<V1Job | null>;
  deleteJob(namespace: string, jobName: string, gracePeriodSeconds?: number): Promise<void>;
  listPodsForJob(namespace: string, jobName: string): Promise<V1Pod[]>;
  getPodLogs(namespace: string, podName: string, tailLines?: number): Promise<string>;
  getPodStatus(namespace: string, podName: string): Promise<PodStatusInfo | null>;
}
