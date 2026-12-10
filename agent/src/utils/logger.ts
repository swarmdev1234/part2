import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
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
      'GITHUB_INSTALLATION_TOKEN',
      'MODEL_API_KEY',
      'GEMINI_API_KEY',
      'API_KEY',
      'headers.authorization',
      'headers.Authorization',
    ],
    censor: '[REDACTED]',
  },
});
