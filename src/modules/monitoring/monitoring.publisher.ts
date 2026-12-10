import { config } from '../../config/env.js';
import { MonitoringEvent, MonitoringEventSchema } from '../../schemas/event.schema.js';
import { logger } from '../../utils/logger.js';
import { withRetry } from '../../utils/backoff.js';

export class MonitoringPublisher {
  private monitoringUrl: string;
  private authSecret: string;
  private isMockMode: boolean;

  constructor(
    monitoringUrl: string = config.MONITORING_SERVICE_URL,
    authSecret: string = config.MONITORING_SERVICE_AUTH_SECRET,
    isMockMode: boolean = config.AGENT_EXECUTION_MODE === 'mock'
  ) {
    this.monitoringUrl = monitoringUrl.replace(/\/+$/, '');
    this.authSecret = authSecret;
    this.isMockMode = isMockMode;
  }

  /**
   * Publish a monitoring event
   */
  public async publishEvent(event: MonitoringEvent): Promise<boolean> {
    const validated = MonitoringEventSchema.parse(event);
    const log = logger.child({
      eventId: validated.eventId,
      eventType: validated.eventType,
      agentId: validated.agentId,
      executionId: validated.executionId,
    });

    log.info(`[MONITORING EVENT] ${validated.eventType}: ${validated.message}`);

    // In mock mode, log event and acknowledge immediately
    if (this.isMockMode) {
      return true;
    }

    try {
      await withRetry(
        async () => {
          // Try standard /internal/v1/events endpoint
          const endpoint = `${this.monitoringUrl}/internal/v1/events`;
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${this.authSecret}`,
            },
            body: JSON.stringify(validated),
            signal: AbortSignal.timeout(3000),
          });

          if (!res.ok) {
            // Also try /internal/v1/agents/events if 404
            if (res.status === 404) {
              const altEndpoint = `${this.monitoringUrl}/internal/v1/agents/events`;
              const altRes = await fetch(altEndpoint, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${this.authSecret}`,
                },
                body: JSON.stringify(validated),
                signal: AbortSignal.timeout(3000),
              });
              if (!altRes.ok) {
                throw new Error(`Monitoring service returned status ${altRes.status}`);
              }
              log.debug({ endpoint: altEndpoint, status: altRes.status }, 'Delivered monitoring event');
              return true;
            }
            throw new Error(`Monitoring service returned status ${res.status}`);
          }
          log.debug({ endpoint, status: res.status }, 'Delivered monitoring event');
          return true;
        },
        { maxRetries: 2, initialDelayMs: 250, backoffFactor: 2 },
        () => true
      );

      return true;
    } catch (error) {
      if (this.isMockMode) {
        log.warn(
          { error: (error as Error).message },
          'Monitoring service offline in mock/dev mode; event recorded locally'
        );
        return false;
      }
      log.error(
        { error: (error as Error).message, monitoringUrl: this.monitoringUrl },
        'Failed to deliver event to Monitoring Service'
      );
      return false;
    }
  }

  /**
   * Helper to create and publish a standard event from AOL
   */
  public async emitLifecycleEvent(
    eventType: MonitoringEvent['eventType'],
    agentId: string,
    executionId: string,
    correlationId: string,
    message: string,
    payload: Record<string, unknown> = {},
    severity: MonitoringEvent['severity'] = 'info',
    extra?: { projectId?: string; taskId?: string; repositoryId?: string; installationId?: number }
  ): Promise<boolean> {
    const event: MonitoringEvent = {
      schemaVersion: 1,
      eventId: `evt_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
      eventType,
      agentId,
      executionId,
      correlationId,
      projectId: extra?.projectId,
      taskId: extra?.taskId,
      repositoryId: extra?.repositoryId,
      installationId: extra?.installationId,
      source: 'aol',
      severity,
      message,
      timestamp: new Date().toISOString(),
      payload,
    };

    return this.publishEvent(event);
  }
}

export const monitoringPublisher = new MonitoringPublisher();
