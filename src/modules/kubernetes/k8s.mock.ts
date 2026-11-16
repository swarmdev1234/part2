import type { V1Job, V1Pod } from '@kubernetes/client-node';
import type { IKubernetesService, JobProvisionOptions, PodStatusInfo } from '../../interfaces/kubernetes.interface.js';
import { logger } from '../../utils/logger.js';

export class MockKubernetesService implements IKubernetesService {
  private secrets: Map<string, Record<string, string>> = new Map();
  private jobs: Map<string, V1Job> = new Map();
  private pods: Map<string, V1Pod> = new Map();
  private podLogs: Map<string, string> = new Map();

  public async initialize(): Promise<void> {
    logger.info('Mock Kubernetes Service ready');
  }

  public async createSecret(
    namespace: string,
    secretName: string,
    data: Record<string, string>
  ): Promise<void> {
    const key = `${namespace}/${secretName}`;
    this.secrets.set(key, data);
    logger.debug({ namespace, secretName }, 'Mock K8s: Secret created');
  }

  public async deleteSecret(namespace: string, secretName: string): Promise<void> {
    const key = `${namespace}/${secretName}`;
    this.secrets.delete(key);
    logger.debug({ namespace, secretName }, 'Mock K8s: Secret deleted');
  }

  public async createJob(options: JobProvisionOptions): Promise<V1Job> {
    const key = `${options.namespace}/${options.jobName}`;
    const podName = `${options.jobName}-pod-1`;

    const job: V1Job = {
      apiVersion: 'batch/v1',
      kind: 'Job',
      metadata: {
        name: options.jobName,
        namespace: options.namespace,
        labels: {
          'swarmdev.io/execution-id': options.executionId,
          'swarmdev.io/agent-id': options.agentId,
          'swarmdev.io/correlation-id': options.correlationId,
          ...(options.labels || {}),
        },
      },
      spec: {
        activeDeadlineSeconds: options.timeoutSeconds,
        ttlSecondsAfterFinished: options.ttlSecondsAfterFinished,
        template: {
          metadata: {
            name: podName,
            labels: {
              'job-name': options.jobName,
            },
          },
          spec: {
            restartPolicy: 'Never',
            containers: [
              {
                name: 'agent-worker',
                image: options.image,
              },
            ],
          },
        },
      },
      status: {
        active: 1,
        startTime: new Date(),
      },
    };

    const pod: V1Pod = {
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: {
        name: podName,
        namespace: options.namespace,
        labels: {
          'job-name': options.jobName,
          'swarmdev.io/execution-id': options.executionId,
        },
      },
      status: {
        phase: 'Running',
        startTime: new Date(),
        containerStatuses: [
          {
            name: 'agent-worker',
            ready: true,
            restartCount: 0,
            image: options.image,
            imageID: 'docker-pullable://mock-image@sha256:12345',
            state: {
              running: {
                startedAt: new Date(),
              },
            },
          },
        ],
      },
    };

    this.jobs.set(key, job);
    this.pods.set(`${options.namespace}/${podName}`, pod);

    // Initial mock logs
    this.podLogs.set(
      podName,
      `[INFO] Agent Worker container started\n[INFO] Initialized workspace\n[INFO] Execution ID: ${options.executionId}`
    );

    logger.info({ namespace: options.namespace, jobName: options.jobName }, 'Mock K8s: Job created');
    return job;
  }

  public async getJob(namespace: string, jobName: string): Promise<V1Job | null> {
    const key = `${namespace}/${jobName}`;
    return this.jobs.get(key) || null;
  }

  public async deleteJob(
    namespace: string,
    jobName: string,
    _gracePeriodSeconds?: number
  ): Promise<void> {
    const key = `${namespace}/${jobName}`;
    this.jobs.delete(key);

    // Also remove associated pods
    for (const [podKey, pod] of this.pods.entries()) {
      if (pod.metadata?.labels?.['job-name'] === jobName) {
        this.pods.delete(podKey);
      }
    }
    logger.info({ namespace, jobName }, 'Mock K8s: Job and associated Pods deleted');
  }

  public async listPodsForJob(namespace: string, jobName: string): Promise<V1Pod[]> {
    const result: V1Pod[] = [];
    for (const pod of this.pods.values()) {
      if (pod.metadata?.namespace === namespace && pod.metadata?.labels?.['job-name'] === jobName) {
        result.push(pod);
      }
    }
    return result;
  }

  public async getPodLogs(_namespace: string, podName: string, _tailLines?: number): Promise<string> {
    return this.podLogs.get(podName) || `[INFO] Standard container log output for ${podName}`;
  }

  public async getPodStatus(namespace: string, podName: string): Promise<PodStatusInfo | null> {
    const pod = this.pods.get(`${namespace}/${podName}`);
    if (!pod) return null;

    return {
      podName,
      phase: (pod.status?.phase as PodStatusInfo['phase']) || 'Running',
      ready: true,
      restartCount: 0,
      startedAt: pod.status?.startTime,
    };
  }

  /**
   * Helper for tests: simulate pod completion
   */
  public simulateJobCompletion(
    namespace: string,
    jobName: string,
    succeeded: boolean,
    summary = 'Job finished'
  ): void {
    const key = `${namespace}/${jobName}`;
    const job = this.jobs.get(key);
    if (job) {
      job.status = {
        succeeded: succeeded ? 1 : 0,
        failed: succeeded ? 0 : 1,
        completionTime: new Date(),
      };
    }

    const podKey = `${namespace}/${jobName}-pod-1`;
    const pod = this.pods.get(podKey);
    if (pod) {
      pod.status = {
        phase: succeeded ? 'Succeeded' : 'Failed',
        containerStatuses: [
          {
            name: 'agent-worker',
            ready: false,
            restartCount: 0,
            image: 'mock-image',
            imageID: 'mock',
            state: {
              terminated: {
                exitCode: succeeded ? 0 : 1,
                reason: succeeded ? 'Completed' : 'Error',
                message: summary,
              },
            },
          },
        ],
      };
    }
  }
}
