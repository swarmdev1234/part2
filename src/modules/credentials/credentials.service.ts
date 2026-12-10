import { config } from '../../config/env.js';
import {
  InstallationTokenRequest,
  InstallationTokenResponse,
  InstallationTokenResponseSchema,
} from '../../schemas/credential.schema.js';
import { CredentialError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { withRetry } from '../../utils/backoff.js';

export class CredentialsService {
  private coreBackendUrl: string;
  private authSecret: string;
  private isMockMode: boolean;

  constructor(
    coreBackendUrl: string = config.CORE_BACKEND_URL,
    authSecret: string = config.CORE_SERVICE_AUTH_SECRET,
    isMockMode: boolean = config.AGENT_EXECUTION_MODE === 'mock'
  ) {
    this.coreBackendUrl = coreBackendUrl.replace(/\/+$/, '');
    this.authSecret = authSecret;
    this.isMockMode = isMockMode;
  }

  /**
   * Request scoped GitHub installation token from Core Backend
   */
  public async getInstallationToken(
    request: InstallationTokenRequest
  ): Promise<InstallationTokenResponse> {
    const log = logger.child({
      executionId: request.executionId,
      installationId: request.installationId,
      repositoryId: request.repositoryId,
    });

    log.info('Requesting installation token from Core Backend');

    // In mock mode, return mock credentials immediately without unnecessary network delays
    if (this.isMockMode) {
      log.info('Mock mode enabled; returning mock installation credentials');
      return {
        token: `ghs_mock_token_${request.executionId}_${Date.now()}`,
        expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
        permissions: {
          contents: 'write',
          pull_requests: 'write',
          issues: 'read',
        },
        repository: request.repositoryId,
      };
    }

    try {
      const startedAt = Date.now();
      const endpoint = `${this.coreBackendUrl}/internal/v1/github/installation-token`;
      log.info({ endpoint }, 'Requesting scoped GitHub installation token from Core Backend');

      const response = await withRetry(
        async () => {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${this.authSecret}`,
            },
            body: JSON.stringify(request),
            signal: AbortSignal.timeout(5000),
          });

          if (!res.ok) {
            const errText = await res.text().catch(() => '');
            throw new Error(`Core Backend returned status ${res.status}: ${errText}`);
          }

          const data = await res.json();
          return InstallationTokenResponseSchema.parse(data);
        },
        { maxRetries: 2, initialDelayMs: 300 },
        () => true
      );

      log.info(
        { expiresAt: response.expiresAt, durationMs: Date.now() - startedAt },
        'Successfully acquired GitHub installation token'
      );
      return response;
    } catch (error) {
      // In mock mode or dev fallback, provide mock token if Core Backend is not reachable
      if (this.isMockMode) {
        log.warn(
          { error: (error as Error).message },
          'Core Backend unavailable in mock mode; returning mock installation credentials'
        );
        return {
          token: `ghs_mock_token_${request.executionId}_${Date.now()}`,
          expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
          permissions: {
            contents: 'write',
            pull_requests: 'write',
            issues: 'read',
          },
          repository: request.repositoryId,
        };
      }

      log.error({ error }, 'Failed to obtain GitHub installation credentials from Core Backend');
      throw new CredentialError(
        `Failed to obtain installation credentials: ${(error as Error).message}`,
        error
      );
    }
  }
}

export const credentialsService = new CredentialsService();
