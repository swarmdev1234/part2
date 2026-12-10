import { Worker, Job } from 'bullmq';
import { config } from '../../config/env.js';
import { AgentCommandSchema, AgentCommand } from '../../schemas/command.schema.js';
import { orchestrationService } from '../orchestration/orchestration.service.js';
import { cancellationService } from '../cancellation/cancellation.service.js';
import { logger } from '../../utils/logger.js';

export class CommandConsumer {
  private worker: Worker | null = null;
  private queueName: string;
  private isRunning: boolean = false;

  constructor(queueName: string = config.COMMAND_QUEUE_NAME) {
    this.queueName = queueName;
  }

  /**
   * Start the BullMQ worker
   */
  public async start(): Promise<void> {
    if (this.isRunning) return;

    const redisConnection = {
      host: config.REDIS_HOST,
      port: config.REDIS_PORT,
      password: config.REDIS_PASSWORD || undefined,
      tls: config.REDIS_TLS ? {} : undefined,
      maxRetriesPerRequest: null, // Required by BullMQ
    };

    logger.info(
      {
        queue: this.queueName,
        prefix: config.REDIS_QUEUE_PREFIX,
        host: config.REDIS_HOST,
        port: config.REDIS_PORT,
        concurrency: config.MAX_CONCURRENT_AGENTS,
      },
      'Starting BullMQ command consumer'
    );

    try {
      this.worker = new Worker(
        this.queueName,
        async (job: Job) => {
          return this.processJob(job);
        },
        {
          connection: redisConnection,
          concurrency: config.MAX_CONCURRENT_AGENTS,
          prefix: config.REDIS_QUEUE_PREFIX,
        }
      );

      this.worker.on('completed', (job: Job) => {
        logger.info(
          { jobId: job.id, name: job.name, queue: this.queueName },
          'BullMQ command job completed'
        );
      });

      this.worker.on('failed', (job: Job | undefined, err: Error) => {
        logger.error(
          { jobId: job?.id, name: job?.name, queue: this.queueName, error: err.message },
          'BullMQ command job failed'
        );
      });

      this.worker.on('error', (err: Error) => {
        const detailedError =
          err.message ||
          ((err as Error & { errors?: Error[] }).errors
            ?.map((e) => e.message)
            .filter(Boolean)
            .join('; ') ??
            err.name);
        logger.warn(
          {
            error: detailedError || 'Unknown Redis connection error',
            host: config.REDIS_HOST,
            port: config.REDIS_PORT,
            queue: this.queueName,
            prefix: config.REDIS_QUEUE_PREFIX,
          },
          `BullMQ worker connection error against ${config.REDIS_HOST}:${config.REDIS_PORT}`
        );
      });

      this.isRunning = true;
      logger.info(
        { queue: this.queueName, prefix: config.REDIS_QUEUE_PREFIX },
        'BullMQ command consumer worker started successfully'
      );
    } catch (error) {
      logger.warn(
        { error: (error as Error).message },
        'Could not connect to Redis for BullMQ consumer (running without active queue worker)'
      );
    }
  }

  /**
   * Process an incoming BullMQ Job or direct command payload
   */
  public async processJob(job: Job | { data: unknown; id?: string }): Promise<unknown> {
    const log = logger.child({ bullmqJobId: job.id, queue: this.queueName });
    log.info('Received command payload from BullMQ queue');

    // 1. Validate incoming command against versioned Zod schema
    const parsed = AgentCommandSchema.safeParse(job.data);
    if (!parsed.success) {
      const issues = parsed.error.format();
      log.error({ issues }, 'Command schema validation failed; rejecting malformed command');
      throw new Error(`Invalid command payload: ${JSON.stringify(issues)}`);
    }

    const command: AgentCommand = parsed.data;
    const cmdLog = log.child({
      commandType: command.commandType,
      commandId: command.commandId,
      executionId: command.executionId,
      agentId: command.agentId,
      correlationId: command.correlationId,
    });

    // 2. Route by commandType
    switch (command.commandType) {
      case 'CREATE_AGENT':
        cmdLog.info(
          {
            projectId: command.projectId,
            repository: command.repository.fullName,
            taskType: command.task.type,
            issueNumber: command.task.issueNumber,
            targetBranch: command.git.targetBranch,
          },
          `Dispatching CREATE_AGENT for ${command.repository.fullName}${command.task.issueNumber ? ` issue #${command.task.issueNumber}` : ''}`
        );
        return await orchestrationService.handleCreateAgent(command);

      case 'CANCEL_AGENT':
        cmdLog.info({ reason: command.reason }, 'Dispatching CANCEL_AGENT command');
        return await cancellationService.cancelExecution(command);

      default:
        cmdLog.error(
          { commandType: (command as { commandType: string }).commandType },
          'Unsupported command type'
        );
        throw new Error(`Unsupported command type: ${(command as { commandType: string }).commandType}`);
    }
  }

  /**
   * Graceful shutdown of the BullMQ worker
   */
  public async stop(): Promise<void> {
    if (!this.worker) return;
    logger.info('Shutting down BullMQ command consumer...');
    try {
      await this.worker.close();
      this.isRunning = false;
      logger.info('BullMQ worker stopped cleanly');
    } catch (err) {
      logger.error({ err }, 'Error during BullMQ worker shutdown');
    }
  }

  public isWorkerRunning(): boolean {
    return this.isRunning;
  }
}

export const commandConsumer = new CommandConsumer();
