import { createRequire } from 'node:module';
import pino from 'pino';
import { config } from '../config/env.js';

const isProduction = config.NODE_ENV === 'production';
const require = createRequire(import.meta.url);

function hasPinoPretty(): boolean {
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

export const logger = pino({
  level: config.LOG_LEVEL,
  formatters: {
    level: (label) => ({ level: label.toUpperCase() }),
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      'token',
      'password',
      'secret',
      'authorization',
      'apiKey',
      'api_key',
      'githubToken',
      'credentials',
      'installationToken',
      'headers.authorization',
      'headers.Authorization',
      '*.token',
      '*.secret',
      '*.apiKey',
    ],
    censor: '[REDACTED]',
  },
  transport:
    !isProduction && hasPinoPretty()
      ? {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname',
          },
        }
      : undefined,
});

export interface LogContext {
  agentId?: string;
  executionId?: string;
  commandId?: string;
  correlationId?: string;
  jobName?: string;
  podName?: string;
  [key: string]: unknown;
}

export function createScopedLogger(context: LogContext): pino.Logger {
  return logger.child(context);
}
