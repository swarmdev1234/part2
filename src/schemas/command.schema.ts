import { z } from 'zod';

export const RepositorySchema = z.object({
  repositoryId: z.string().min(1, 'Repository ID is required'),
  owner: z.string().min(1, 'Repository owner is required'),
  name: z.string().min(1, 'Repository name is required'),
  fullName: z.string().min(1, 'Full repository name is required'),
  defaultBranch: z.string().default('main'),
  installationId: z.number().int().positive('GitHub installation ID must be a positive integer'),
});

export const TaskSchema = z.object({
  type: z.enum(['GITHUB_ISSUE', 'CUSTOM_TASK', 'PULL_REQUEST_REVIEW']).default('GITHUB_ISSUE'),
  issueNumber: z.number().int().positive().optional(),
  title: z.string().optional(),
  description: z.string().min(1, 'Task description is required'),
});

export const GitConfigSchema = z.object({
  baseBranch: z.string().default('main'),
  targetBranch: z.string().min(1, 'Target branch is required'),
});

export const AgentConfigSchema = z.object({
  provider: z.string().default('mock'),
  model: z.string().default('gpt-4o'),
  customCommand: z.string().optional(),
  apiKeySecretName: z.string().optional(),
});

export const ExecutionResourceSchema = z.object({
  timeoutSeconds: z.number().int().positive().default(1800),
  cpuRequest: z.string().default('250m'),
  cpuLimit: z.string().default('1'),
  memoryRequest: z.string().default('512Mi'),
  memoryLimit: z.string().default('2Gi'),
});

export const CreateAgentCommandSchema = z.object({
  schemaVersion: z.literal(1),
  commandId: z.string().min(1, 'Command ID is required'),
  correlationId: z.string().min(1, 'Correlation ID is required'),
  commandType: z.literal('CREATE_AGENT'),
  agentId: z.string().min(1, 'Agent ID is required'),
  executionId: z.string().min(1, 'Execution ID is required'),
  projectId: z.string().min(1, 'Project ID is required'),
  requestedBy: z.string().min(1, 'Requested by user ID is required'),
  repository: RepositorySchema,
  task: TaskSchema,
  git: GitConfigSchema,
  agentConfig: AgentConfigSchema.default({ provider: 'mock', model: 'gpt-4o' }),
  execution: ExecutionResourceSchema.default({
    timeoutSeconds: 1800,
    cpuRequest: '250m',
    cpuLimit: '1',
    memoryRequest: '512Mi',
    memoryLimit: '2Gi',
  }),
  createdAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)),
});

export const CancelAgentCommandSchema = z.object({
  schemaVersion: z.literal(1),
  commandId: z.string().min(1, 'Command ID is required'),
  correlationId: z.string().min(1, 'Correlation ID is required'),
  commandType: z.literal('CANCEL_AGENT'),
  agentId: z.string().min(1, 'Agent ID is required'),
  executionId: z.string().min(1, 'Execution ID is required'),
  reason: z.string().optional().default('Cancellation requested by user'),
  requestedBy: z.string().min(1, 'Requested by user ID is required'),
  createdAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)),
});

export const AgentCommandSchema = z.discriminatedUnion('commandType', [
  CreateAgentCommandSchema,
  CancelAgentCommandSchema,
]);

export type Repository = z.infer<typeof RepositorySchema>;
export type Task = z.infer<typeof TaskSchema>;
export type GitConfig = z.infer<typeof GitConfigSchema>;
export type AgentConfig = z.infer<typeof AgentConfigSchema>;
export type ExecutionResource = z.infer<typeof ExecutionResourceSchema>;
export type CreateAgentCommand = z.infer<typeof CreateAgentCommandSchema>;
export type CancelAgentCommand = z.infer<typeof CancelAgentCommandSchema>;
export type AgentCommand = z.infer<typeof AgentCommandSchema>;
