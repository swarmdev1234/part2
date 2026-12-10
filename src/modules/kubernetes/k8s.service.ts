import type { V1Job, V1Pod, V1Secret } from '@kubernetes/client-node';
import type {
  IKubernetesService,
  JobProvisionOptions,
  PodStatusInfo,
} from '../../interfaces/kubernetes.interface.js';
import { k8sClientFactory } from './k8s.client.js';
import { MockKubernetesService } from './k8s.mock.js';
import { KubernetesError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

export class KubernetesService implements IKubernetesService {
  private mockService: MockKubernetesService = new MockKubernetesService();

  public async initialize(): Promise<void> {
    k8sClientFactory.initialize();
  }

  public getMockService(): MockKubernetesService {
    return this.mockService;
  }

  public async createSecret(
    namespace: string,
    secretName: string,
    data: Record<string, string>
  ): Promise<void> {
    if (k8sClientFactory.getMode() === 'mock') {
      return this.mockService.createSecret(namespace, secretName, data);
    }

    const coreApi = k8sClientFactory.getCoreApi();
    if (!coreApi) throw new KubernetesError('KUBERNETES_API_ERROR', 'CoreV1Api client not available');

    // Base64 encode values for secret
    const encodedData: Record<string, string> = {};
    for (const [k, v] of Object.entries(data)) {
      encodedData[k] = Buffer.from(v, 'utf8').toString('base64');
    }

    const secretBody: V1Secret = {
      apiVersion: 'v1',
      kind: 'Secret',
      metadata: {
        name: secretName,
        namespace,
        labels: {
          'app.kubernetes.io/managed-by': 'swarmdev-aol',
        },
      },
      type: 'Opaque',
      data: encodedData,
    };

    try {
      await coreApi.createNamespacedSecret({
        namespace,
        body: secretBody,
      });
      logger.info({ namespace, secretName }, 'Kubernetes Secret created');
    } catch (error) {
      logger.error({ error, namespace, secretName }, 'Failed to create Kubernetes Secret');
      throw new KubernetesError(
        'KUBERNETES_API_ERROR',
        `Failed to create Kubernetes secret ${secretName}: ${(error as Error).message}`
      );
    }
  }

  public async deleteSecret(namespace: string, secretName: string): Promise<void> {
    if (k8sClientFactory.getMode() === 'mock') {
      return this.mockService.deleteSecret(namespace, secretName);
    }

    const coreApi = k8sClientFactory.getCoreApi();
    if (!coreApi) return;

    try {
      await coreApi.deleteNamespacedSecret({
        name: secretName,
        namespace,
      });
      logger.info({ namespace, secretName }, 'Kubernetes Secret deleted');
    } catch (error) {
      logger.warn(
        { error: (error as Error).message, namespace, secretName },
        'Could not delete Kubernetes Secret (may already be deleted)'
      );
    }
  }

  public async createJob(options: JobProvisionOptions): Promise<V1Job> {
    if (k8sClientFactory.getMode() === 'mock') {
      return this.mockService.createJob(options);
    }

    const batchApi = k8sClientFactory.getBatchApi();
    if (!batchApi) throw new KubernetesError('KUBERNETES_API_ERROR', 'BatchV1Api client not available');

    // Convert env record to k8s env vars
    const envVars = Object.entries(options.env).map(([name, value]) => ({
      name,
      value,
    }));

    const jobSpec: V1Job = {
      apiVersion: 'batch/v1',
      kind: 'Job',
      metadata: {
        name: options.jobName,
        namespace: options.namespace,
        labels: {
          'app.kubernetes.io/name': 'swarmdev-agent',
          'app.kubernetes.io/managed-by': 'swarmdev-aol',
          'swarmdev.io/execution-id': options.executionId,
          'swarmdev.io/agent-id': options.agentId,
          'swarmdev.io/correlation-id': options.correlationId,
          ...(options.labels || {}),
        },
        annotations: options.annotations || {},
      },
      spec: {
        backoffLimit: 0, // Do not restart on failure; failures must be inspected
        activeDeadlineSeconds: options.timeoutSeconds,
        ttlSecondsAfterFinished: options.ttlSecondsAfterFinished,
        template: {
          metadata: {
            name: `${options.jobName}-pod`,
            labels: {
              'job-name': options.jobName,
              'swarmdev.io/execution-id': options.executionId,
              'swarmdev.io/agent-id': options.agentId,
            },
          },
          spec: {
            restartPolicy: 'Never',
            serviceAccountName: options.serviceAccountName,
            automountServiceAccountToken: false, // Critical security rule: agent must not have k8s api access
            securityContext: {
              runAsNonRoot: true,
              runAsUser: 10001,
              runAsGroup: 10001,
              fsGroup: 10001,
              seccompProfile: {
                type: 'RuntimeDefault',
              },
            },
            containers: [
              {
                name: 'agent-worker',
                image: options.image,
                imagePullPolicy: options.imagePullPolicy,
                env: envVars,
                envFrom: options.secretName
                  ? [
                      {
                        secretRef: {
                          name: options.secretName,
                        },
                      },
                    ]
                  : undefined,
                resources: {
                  requests: {
                    cpu: options.cpuRequest,
                    memory: options.memoryRequest,
                  },
                  limits: {
                    cpu: options.cpuLimit,
                    memory: options.memoryLimit,
                  },
                },
                securityContext: {
                  allowPrivilegeEscalation: false,
                  readOnlyRootFilesystem: false,
                  capabilities: {
                    drop: ['ALL'],
                  },
                },
              },
            ],
          },
        },
      },
    };

    try {
      const created = await batchApi.createNamespacedJob({
        namespace: options.namespace,
        body: jobSpec,
      });
      logger.info(
        {
          namespace: options.namespace,
          jobName: options.jobName,
          executionId: options.executionId,
          image: options.image,
          serviceAccountName: options.serviceAccountName,
          secretName: options.secretName || null,
          timeoutSeconds: options.timeoutSeconds,
        },
        `Kubernetes Job ${options.jobName} submitted to namespace ${options.namespace}`
      );
      return created;
    } catch (error) {
      logger.error({ error, namespace: options.namespace, jobName: options.jobName }, 'Failed to create Kubernetes Job');
      throw new KubernetesError(
        'JOB_CREATION_FAILED',
        `Failed to submit Kubernetes job ${options.jobName}: ${(error as Error).message}`
      );
    }
  }

  public async getJob(namespace: string, jobName: string): Promise<V1Job | null> {
    if (k8sClientFactory.getMode() === 'mock') {
      return this.mockService.getJob(namespace, jobName);
    }

    const batchApi = k8sClientFactory.getBatchApi();
    if (!batchApi) return null;

    try {
      return await batchApi.readNamespacedJob({
        name: jobName,
        namespace,
      });
    } catch (error) {
      logger.debug({ error: (error as Error).message, jobName }, 'Job not found or error reading job');
      return null;
    }
  }

  public async deleteJob(
    namespace: string,
    jobName: string,
    gracePeriodSeconds: number = 30
  ): Promise<void> {
    if (k8sClientFactory.getMode() === 'mock') {
      return this.mockService.deleteJob(namespace, jobName, gracePeriodSeconds);
    }

    const batchApi = k8sClientFactory.getBatchApi();
    if (!batchApi) return;

    try {
      await batchApi.deleteNamespacedJob({
        name: jobName,
        namespace,
        propagationPolicy: 'Background',
        gracePeriodSeconds,
      });
      logger.info({ namespace, jobName }, 'Kubernetes Job deleted');
    } catch (error) {
      logger.warn(
        { error: (error as Error).message, namespace, jobName },
        'Could not delete Kubernetes Job (may already be deleted)'
      );
    }
  }

  public async listPodsForJob(namespace: string, jobName: string): Promise<V1Pod[]> {
    if (k8sClientFactory.getMode() === 'mock') {
      return this.mockService.listPodsForJob(namespace, jobName);
    }

    const coreApi = k8sClientFactory.getCoreApi();
    if (!coreApi) return [];

    try {
      const res = await coreApi.listNamespacedPod({
        namespace,
        labelSelector: `job-name=${jobName}`,
      });
      return res.items || [];
    } catch (error) {
      logger.error({ error, namespace, jobName }, 'Failed to list pods for job');
      return [];
    }
  }

  public async getPodLogs(namespace: string, podName: string, tailLines: number = 200): Promise<string> {
    if (k8sClientFactory.getMode() === 'mock') {
      return this.mockService.getPodLogs(namespace, podName, tailLines);
    }

    const coreApi = k8sClientFactory.getCoreApi();
    if (!coreApi) return '';

    try {
      const logs = await coreApi.readNamespacedPodLog({
        name: podName,
        namespace,
        container: 'agent-worker',
        tailLines,
      });
      const text = typeof logs === 'string' ? logs : JSON.stringify(logs);
      logger.debug(
        { namespace, podName, tailLines, logBytes: text.length },
        'Fetched Pod logs from Kubernetes'
      );
      return text;
    } catch (error) {
      logger.warn(
        { error: (error as Error).message, namespace, podName },
        'Could not read Pod logs from Kubernetes'
      );
      return '';
    }
  }

  public async getPodStatus(namespace: string, podName: string): Promise<PodStatusInfo | null> {
    if (k8sClientFactory.getMode() === 'mock') {
      return this.mockService.getPodStatus(namespace, podName);
    }

    const coreApi = k8sClientFactory.getCoreApi();
    if (!coreApi) return null;

    try {
      const pod = await coreApi.readNamespacedPod({
        name: podName,
        namespace,
      });

      const containerStatus = pod.status?.containerStatuses?.[0];
      const phase = (pod.status?.phase as PodStatusInfo['phase']) || 'Unknown';
      const ready = containerStatus?.ready || false;
      const restartCount = containerStatus?.restartCount || 0;

      let exitCode: number | undefined;
      let reason: string | undefined;
      let message: string | undefined;

      if (containerStatus?.state?.terminated) {
        exitCode = containerStatus.state.terminated.exitCode;
        reason = containerStatus.state.terminated.reason;
        message = containerStatus.state.terminated.message;
      } else if (containerStatus?.state?.waiting) {
        reason = containerStatus.state.waiting.reason;
        message = containerStatus.state.waiting.message;
      }

      return {
        podName,
        phase,
        ready,
        restartCount,
        exitCode,
        reason,
        message,
        startedAt: pod.status?.startTime,
      };
    } catch (error) {
      logger.debug({ error: (error as Error).message, podName }, 'Error fetching pod status');
      return null;
    }
  }
}

export const kubernetesService = new KubernetesService();
