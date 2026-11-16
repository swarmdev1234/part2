import type { WorkerEnv } from '../config/worker-env.js';
import { logger } from '../utils/logger.js';

export class AgentMonitoringClient {
  private config: WorkerEnv;
  private endpoint: string;

  constructor(config: WorkerEnv) {
    this.config = config;
    this.endpoint = `${config.MONITORING_SERVICE_URL.replace(/\/+$/, '')}/internal/v1/events`;
  }

  /**
   * Send an event to the monitoring ingestion service
   */
  public async sendEvent(
    eventType: string,
    message: string,
    payload: Record<string, unknown> = {},
    severity: 'debug' | 'info' | 'warn' | 'error' = 'info'
  ): Promise<boolean> {
    const eventId = `evt_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const event = {
      schemaVersion: 1,
      eventId,
      eventType,
      agentId: this.config.AGENT_ID,
      executionId: this.config.EXECUTION_ID,
      correlationId: this.config.CORRELATION_ID,
      projectId: this.config.PROJECT_ID,
      repositoryId: this.config.REPO_NAME,
      installationId: this.config.INSTALLATION_ID,
      source: 'agent-worker',
      severity,
      message,
      timestamp: new Date().toISOString(),
      payload,
    };

    logger.info({ eventType, message }, `[AGENT PROGRESS] ${message}`);

    try {
      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.MONITORING_SERVICE_AUTH_SECRET}`,
        },
        body: JSON.stringify(event),
        signal: AbortSignal.timeout(3000),
      });

      if (!res.ok) {
        // Try fallback endpoint /internal/v1/agents/events
        const altEndpoint = `${this.config.MONITORING_SERVICE_URL.replace(/\/+$/, '')}/internal/v1/agents/events`;
        await fetch(altEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.MONITORING_SERVICE_AUTH_SECRET}`,
          },
          body: JSON.stringify(event),
          signal: AbortSignal.timeout(3000),
        }).catch(() => {});
      }
      return true;
    } catch {
      // In development or mock mode, logging locally is sufficient
      return false;
    }
  }

  /**
   * Helper to send human-readable agent progress update
   */
  public async sendProgress(message: string, payload?: Record<string, unknown>): Promise<boolean> {
    return this.sendEvent('AGENT_PROGRESS', message, payload || {});
  }

  /**
   * Helper to send human-readable agent narrative message
   */
  public async sendMessage(message: string, payload?: Record<string, unknown>): Promise<boolean> {
    return this.sendEvent('AGENT_MESSAGE', message, payload || {});
  }
}
