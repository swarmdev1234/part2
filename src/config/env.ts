import dotenv from 'dotenv';
import { z } from 'zod';

// Load environment variables from .env if present
dotenv.config();

const envSchema = z.object({
  // Application
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3002),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  // Redis & BullMQ
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().default(6379),
  REDIS_PASSWORD: z.string().optional().default(''),
  REDIS_TLS: z
    .string()
    .transform((val) => val === 'true')
    .default('false'),
  REDIS_QUEUE_PREFIX: z.string().default('swarmdev'),
  COMMAND_QUEUE_NAME: z.string().default('agent.commands.v1'),

  // Kubernetes Orchestration
  KUBERNETES_CONFIG_MODE: z
    .enum(['in-cluster', 'kubeconfig', 'mock'])
    .default(process.env.NODE_ENV === 'test' ? 'mock' : 'kubeconfig'),
  KUBERNETES_NAMESPACE: z.string().default('swarmdev-agents'),
  KUBERNETES_JOB_IMAGE: z.string().default('ghcr.io/swarmdev/agent-worker:latest'),
  KUBERNETES_IMAGE_PULL_POLICY: z.enum(['Always', 'Never', 'IfNotPresent']).default('IfNotPresent'),
  KUBERNETES_JOB_TTL_SECONDS: z.coerce.number().default(3600),
  KUBERNETES_DEFAULT_CPU_REQUEST: z.string().default('250m'),
  KUBERNETES_DEFAULT_CPU_LIMIT: z.string().default('1'),
  KUBERNETES_DEFAULT_MEMORY_REQUEST: z.string().default('512Mi'),
  KUBERNETES_DEFAULT_MEMORY_LIMIT: z.string().default('2Gi'),
  KUBERNETES_SERVICE_ACCOUNT: z.string().default('swarmdev-agent-sa'),

  // Execution & Concurrency
  MAX_CONCURRENT_AGENTS: z.coerce.number().positive().default(1),
  DEFAULT_EXECUTION_TIMEOUT: z.coerce.number().positive().default(1800),
  MAX_EXECUTION_TIMEOUT: z.coerce.number().positive().default(3600),
  AGENT_WORKSPACE_PATH: z.string().default('/workspace'),
  AGENT_EXECUTION_MODE: z.enum(['real', 'mock']).default('mock'),

  // Core Backend Integration
  CORE_BACKEND_URL: z.string().url().default('http://localhost:3001'),
  CORE_SERVICE_AUTH_SECRET: z.string().min(1).default('dev-core-secret-key-12345'),

  // Monitoring Service Integration
  MONITORING_SERVICE_URL: z.string().url().default('http://localhost:3003'),
  MONITORING_SERVICE_AUTH_SECRET: z.string().min(1).default('dev-monitoring-secret-key-12345'),

  // Coding Agent Defaults
  CODING_AGENT_PROVIDER: z.string().default('mock'),
  CODING_AGENT_COMMAND: z.string().optional().default(''),
  CODING_AGENT_DEFAULT_MODEL: z.string().default('gpt-4o'),
  CODING_AGENT_TIMEOUT: z.coerce.number().default(1200),
  MODEL_API_KEY_SECRET_NAME: z.string().default('swarmdev-model-credentials'),
  MODEL_API_KEY: z.string().optional().default(''),
  GEMINI_API_KEY: z.string().optional().default(''),
});

export type EnvConfig = z.infer<typeof envSchema>;

let parsedEnv: EnvConfig;

try {
  parsedEnv = envSchema.parse(process.env);
} catch (error) {
  if (error instanceof z.ZodError) {
    const formatted = error.errors.map((e) => `  - ${e.path.join('.')}: ${e.message}`).join('\n');
    console.error(`Invalid environment configuration:\n${formatted}`);
    process.exit(1);
  }
  throw error;
}

export const config = parsedEnv;
