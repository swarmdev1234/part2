import * as k8s from '@kubernetes/client-node';
import { config } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export class KubernetesClientFactory {
  private kc: k8s.KubeConfig;
  private batchV1Api: k8s.BatchV1Api | null = null;
  private coreV1Api: k8s.CoreV1Api | null = null;
  private mode: 'in-cluster' | 'kubeconfig' | 'mock';

  constructor(mode: 'in-cluster' | 'kubeconfig' | 'mock' = config.KUBERNETES_CONFIG_MODE) {
    this.mode = mode;
    this.kc = new k8s.KubeConfig();
  }

  public initialize(): void {
    if (this.mode === 'mock') {
      logger.info('Initializing Kubernetes Client in MOCK mode');
      return;
    }

    try {
      if (this.mode === 'in-cluster') {
        logger.info('Loading in-cluster Kubernetes configuration');
        this.kc.loadFromCluster();
      } else {
        logger.info('Loading kubeconfig from default local path');
        this.kc.loadFromDefault();
      }

      this.batchV1Api = this.kc.makeApiClient(k8s.BatchV1Api);
      this.coreV1Api = this.kc.makeApiClient(k8s.CoreV1Api);
      const currentContext = this.kc.getCurrentContext();
      const clusterServer = this.kc.getCurrentCluster()?.server;
      logger.info(
        { mode: this.mode, currentContext, clusterServer },
        'Kubernetes API clients initialized successfully'
      );
    } catch (error) {
      logger.warn(
        { error: (error as Error).message },
        'Could not initialize live Kubernetes client; falling back to mock mode for testing'
      );
      this.mode = 'mock';
    }
  }

  public getBatchApi(): k8s.BatchV1Api | null {
    return this.batchV1Api;
  }

  public getCoreApi(): k8s.CoreV1Api | null {
    return this.coreV1Api;
  }

  public getMode(): 'in-cluster' | 'kubeconfig' | 'mock' {
    if (this.mode === 'mock' || !this.batchV1Api || !this.coreV1Api) {
      return 'mock';
    }
    return this.mode;
  }

  public getKubeConfig(): k8s.KubeConfig {
    return this.kc;
  }
}

export const k8sClientFactory = new KubernetesClientFactory();
