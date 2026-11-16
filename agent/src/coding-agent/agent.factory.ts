import type { CodingAgent, AgentConfiguration } from './agent.interface.js';
import { MockCodingAgent } from './mock-coding-agent.js';
import { CliCodingAgent } from './cli-coding-agent.js';
import { logger } from '../utils/logger.js';

export class AgentFactory {
  public static createAgent(config: AgentConfiguration, executionMode: 'real' | 'mock'): CodingAgent {
    if (executionMode === 'mock' || config.provider === 'mock') {
      logger.info('Initializing MOCK Coding Agent (demo mode without AI API costs)');
      return new MockCodingAgent();
    }

    if (!config.command) {
      logger.warn('No CLI command provided for real agent provider; falling back to MockCodingAgent');
      return new MockCodingAgent();
    }

    logger.info(
      { provider: config.provider, model: config.model },
      'Initializing real CLI Coding Agent'
    );
    return new CliCodingAgent(config);
  }
}
