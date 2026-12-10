import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

export const WorkerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  // Execution Identity
  AGENT_ID: z.string().min(1, 'AGENT_ID is required'),
  EXECUTION_ID: z.string().min(1, 'EXECUTION_ID is required'),
  COMMAND_ID: z.string().min(1, 'COMMAND_ID is required'),
  CORRELATION_ID: z.string().min(1, 'CORRELATION_ID is required'),
  PROJECT_ID: z.string().optional(),
  REQUESTED_BY: z.string().optional().default('unknown'),

  // Repository details
  REPO_OWNER: z.string().min(1, 'REPO_OWNER is required'),
  REPO_NAME: z.string().min(1, 'REPO_NAME is required'),
  REPO_FULL_NAME: z.string().min(1, 'REPO_FULL_NAME is required'),
  REPO_DEFAULT_BRANCH: z.string().default('main'),
  INSTALLATION_ID: z.coerce.number().optional(),

  // Git branches
  BASE_BRANCH: z.string().default('main'),
  TARGET_BRANCH: z.string().min(1, 'TARGET_BRANCH is required'),

  // Task details
  TASK_TYPE: z.string().default('GITHUB_ISSUE'),
  TASK_ISSUE_NUMBER: z.string().optional(),
  TASK_TITLE: z.string().optional(),
  TASK_DESCRIPTION: z.string().min(1, 'TASK_DESCRIPTION is required'),

  // Credentials
  GITHUB_INSTALLATION_TOKEN: z.string().optional().default(''),
  MODEL_API_KEY: z.string().optional().default(''),
  GEMINI_API_KEY: z.string().optional().default(''),

  // Coding Agent Configuration
  CODING_AGENT_PROVIDER: z.string().default('mock'),
  CODING_AGENT_MODEL: z.string().default('gpt-4o'),
  CODING_AGENT_TIMEOUT: z.coerce.number().default(1200),
  CODING_AGENT_COMMAND: z.string().optional().default(''),
  AGENT_WORKSPACE_PATH: z.string().default('/workspace'),
  AGENT_EXECUTION_MODE: z.enum(['real', 'mock']).default('mock'),

  // Monitoring
  MONITORING_SERVICE_URL: z.string().url().default('http://localhost:3003'),
  MONITORING_SERVICE_AUTH_SECRET: z.string().default('dev-monitoring-secret-key-12345'),
  HEARTBEAT_INTERVAL_MS: z.coerce.number().default(10000),
});

export type WorkerEnv = z.infer<typeof WorkerEnvSchema>;

export function loadWorkerConfig(): WorkerEnv {
  try {
    const parsed = WorkerEnvSchema.parse(process.env);
    if (!parsed.MODEL_API_KEY && parsed.GEMINI_API_KEY) {
      parsed.MODEL_API_KEY = parsed.GEMINI_API_KEY;
    }
    return parsed;
  } catch (error) {
    if (error instanceof z.ZodError) {
      const formatted = error.errors.map((e) => `  - ${e.path.join('.')}: ${e.message}`).join('\n');
      console.error(`Invalid Agent Worker environment configuration:\n${formatted}`);
      process.exit(1);
    }
    throw error;
  }
}
