import { z } from 'zod';

export const InstallationTokenRequestSchema = z.object({
  installationId: z.number().int().positive('Installation ID must be a positive integer'),
  repositoryId: z.string().min(1, 'Repository ID is required'),
  executionId: z.string().min(1, 'Execution ID is required'),
});

export const InstallationTokenResponseSchema = z.object({
  token: z.string().min(1, 'Installation token is required'),
  expiresAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)),
  permissions: z.record(z.string()).optional(),
  repository: z.string().optional(),
});

export type InstallationTokenRequest = z.infer<typeof InstallationTokenRequestSchema>;
export type InstallationTokenResponse = z.infer<typeof InstallationTokenResponseSchema>;
