import type { AgentMonitoringClient } from './agent-monitoring.client.js';
import { logger } from '../utils/logger.js';

export class HeartbeatService {
  private client: AgentMonitoringClient;
  private intervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private sequence: number = 0;

  constructor(client: AgentMonitoringClient, intervalMs: number = 10000) {
    this.client = client;
    this.intervalMs = intervalMs;
  }

  public start(): void {
    if (this.timer) return;

    logger.debug({ intervalMs: this.intervalMs }, 'Starting agent heartbeat service');

    // Send first heartbeat immediately
    this.sendHeartbeat().catch(() => {});

    this.timer = setInterval(() => {
      this.sendHeartbeat().catch(() => {});
    }, this.intervalMs);
  }

  private async sendHeartbeat(): Promise<void> {
    this.sequence++;
    await this.client.sendEvent(
      'AGENT_HEARTBEAT',
      'Agent heartbeat',
      {
        sequence: this.sequence,
        uptimeSeconds: process.uptime(),
        memoryUsage: process.memoryUsage(),
      },
      'debug'
    );
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.debug('Stopped agent heartbeat service');
    }
  }
}
