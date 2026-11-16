import { z } from 'zod';

export const PullRequestResultSchema = z.object({
  number: z.number().int().positive(),
  url: z.string().url(),
  title: z.string().optional(),
  targetBranch: z.string().optional(),
});

export const TestResultSchema = z.object({
  executed: z.boolean(),
  passed: z.boolean(),
  summary: z.string(),
  totalTests: z.number().int().optional(),
  failedTests: z.number().int().optional(),
});

export const AgentExecutionResultSchema = z.object({
  agentId: z.string().min(1),
  executionId: z.string().min(1),
  status: z.enum(['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT']),
  summary: z.string(),
  branchName: z.string().nullable().optional(),
  commitSha: z.string().nullable().optional(),
  pullRequest: PullRequestResultSchema.nullable().optional(),
  tests: TestResultSchema.nullable().optional(),
  error: z
    .object({
      code: z.string(),
      message: z.string(),
      details: z.unknown().optional(),
    })
    .nullable()
    .optional(),
  startedAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)),
  completedAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)),
});

export type PullRequestResult = z.infer<typeof PullRequestResultSchema>;
export type TestResult = z.infer<typeof TestResultSchema>;
export type AgentExecutionResult = z.infer<typeof AgentExecutionResultSchema>;
