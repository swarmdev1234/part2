import { z } from 'zod';

export const EventSeveritySchema = z.enum(['debug', 'info', 'warn', 'error']);

export const EventSourceSchema = z.enum(['aol', 'agent-worker']);

export const MonitoringEventTypeSchema = z.enum([
  // Lifecycle
  'AGENT_CREATED',
  'AGENT_QUEUED',
  'AGENT_PROVISIONING',
  'AGENT_STARTING',
  'AGENT_STARTED',
  'AGENT_COMPLETED',
  'AGENT_FAILED',
  'AGENT_CANCELLED',
  'AGENT_TIMED_OUT',

  // Execution & Progress
  'AGENT_PROGRESS',
  'AGENT_MESSAGE',
  'AGENT_LOG',
  'AGENT_HEARTBEAT',
  'AGENT_ERROR',
  'AGENT_WARNING',
  'COMMAND_EXECUTED',
  'TESTS_STARTED',
  'TESTS_COMPLETED',

  // Git / GitHub
  'REPOSITORY_CLONED',
  'BRANCH_CREATED',
  'DEPENDENCIES_INSTALLED',
  'CODE_CHANGES_COMMITTED',
  'COMMIT_CREATED',
  'PULL_REQUEST_CREATED',
  'PULL_REQUEST_UPDATED',

  // Infrastructure Specific
  'IMAGE_PULL_FAILED',
  'POD_SCHEDULE_FAILED',
  'CREDENTIAL_RETRIEVAL_FAILED',
  'REPOSITORY_CLONE_FAILED',
  'EXECUTION_TIMEOUT',
]);

export const MonitoringEventSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  eventId: z.string().min(1, 'Event ID is required'),
  eventType: MonitoringEventTypeSchema,
  agentId: z.string().min(1, 'Agent ID is required'),
  executionId: z.string().min(1, 'Execution ID is required'),
  projectId: z.string().optional(),
  taskId: z.string().optional(),
  repositoryId: z.string().optional(),
  installationId: z.number().int().optional(),
  correlationId: z.string().min(1, 'Correlation ID is required'),
  source: EventSourceSchema.default('aol'),
  severity: EventSeveritySchema.default('info'),
  message: z.string().min(1, 'Event message is required'),
  timestamp: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)),
  payload: z.record(z.unknown()).default({}),
});

export type EventSeverity = z.infer<typeof EventSeveritySchema>;
export type EventSource = z.infer<typeof EventSourceSchema>;
export type MonitoringEventType = z.infer<typeof MonitoringEventTypeSchema>;
export type MonitoringEvent = z.infer<typeof MonitoringEventSchema>;
