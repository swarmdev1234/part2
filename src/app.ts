import Fastify, { FastifyInstance, FastifyError } from 'fastify';
import cors from '@fastify/cors';
import sensible from '@fastify/sensible';
import { logger } from './utils/logger.js';
import { AppError } from './utils/errors.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { executionRoutes } from './modules/orchestration/execution.routes.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: true,
    disableRequestLogging: false,
    trustProxy: true,
  });

  // Plugins
  await app.register(cors, {
    origin: '*',
  });

  await app.register(sensible);

  // Custom Error Handler
  app.setErrorHandler((error: FastifyError | AppError | Error, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: error.code,
        message: error.message,
        details: error.details,
      });
    }

    if ('validation' in error && error.validation) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        message: error.message,
        details: error.validation,
      });
    }

    logger.error({ error }, 'Unhandled server error');
    return reply.status(500).send({
      error: 'INTERNAL_ERROR',
      message: 'An unexpected internal error occurred',
    });
  });

  // Register routes
  await app.register(healthRoutes);
  await app.register(executionRoutes);

  return app;
}
