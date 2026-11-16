import { config } from '../../config/env.js';
import type { CreateAgentCommand } from '../../schemas/command.schema.js';
import type { JobProvisionOptions } from '../../interfaces/kubernetes.interface.js';
import { getJobNameForExecution, getSecretNameForExecution } from '../../utils/k8s-sanitize.js';
import { AppError } from '../../utils/errors.js';

export class JobBuilder {
  /**
   * Validate requested resources against platform limits
   */
  public static validateResources(command: CreateAgentCommand): void {
    const requestedTimeout = command.execution?.timeoutSeconds || config.DEFAULT_EXECUTION_TIMEOUT;
    if (requestedTimeout > config.MAX_EXECUTION_TIMEOUT) {
      throw new AppError(
        'RESOURCE_LIMIT_EXCEEDED',
        `Requested timeout ${requestedTimeout}s exceeds platform maximum of ${config.MAX_EXECUTION_TIMEOUT}s`,
        400
      );
    }
  }

  /**
   * Builds the JobProvisionOptions for an execution
   */
  public static buildJobOptions(
    command: CreateAgentCommand,
    installationToken?: string
  ): { jobOptions: JobProvisionOptions; secretData?: Record<string, string>; secretName?: string } {
    this.validateResources(command);

    const jobName = getJobNameForExecution(command.executionId);
    const secretName = getSecretNameForExecution(command.executionId);

    // Prepare container environment variables
    const env: Record<string, string> = {
      NODE_ENV: config.NODE_ENV,
      AGENT_ID: command.agentId,
      EXECUTION_ID: command.executionId,
      COMMAND_ID: command.commandId,
      CORRELATION_ID: command.correlationId,
      PROJECT_ID: command.projectId,
      REQUESTED_BY: command.requestedBy,

      // Repository details
      REPO_OWNER: command.repository.owner,
      REPO_NAME: command.repository.name,
      REPO_FULL_NAME: command.repository.fullName,
      REPO_DEFAULT_BRANCH: command.repository.defaultBranch || 'main',
      INSTALLATION_ID: String(command.repository.installationId),

      // Git details
      BASE_BRANCH: command.git.baseBranch || 'main',
      TARGET_BRANCH: command.git.targetBranch,

      // Task details
      TASK_TYPE: command.task.type,
      TASK_ISSUE_NUMBER: command.task.issueNumber ? String(command.task.issueNumber) : '',
      TASK_TITLE: command.task.title || '',
      TASK_DESCRIPTION: command.task.description,

      // Agent configuration
      CODING_AGENT_PROVIDER: command.agentConfig?.provider || config.CODING_AGENT_PROVIDER,
      CODING_AGENT_MODEL: command.agentConfig?.model || config.CODING_AGENT_DEFAULT_MODEL,
      CODING_AGENT_TIMEOUT: String(command.execution?.timeoutSeconds || config.DEFAULT_EXECUTION_TIMEOUT),
      AGENT_WORKSPACE_PATH: config.AGENT_WORKSPACE_PATH,
      AGENT_EXECUTION_MODE: config.AGENT_EXECUTION_MODE,

      // Monitoring details
      MONITORING_SERVICE_URL: config.MONITORING_SERVICE_URL,
      MONITORING_SERVICE_AUTH_SECRET: config.MONITORING_SERVICE_AUTH_SECRET,
    };

    // Prepare secret data
    let secretData: Record<string, string> | undefined;
    if (installationToken) {
      secretData = {
        GITHUB_INSTALLATION_TOKEN: installationToken,
      };
    }

    const jobOptions: JobProvisionOptions = {
      jobName,
      namespace: config.KUBERNETES_NAMESPACE,
      executionId: command.executionId,
      agentId: command.agentId,
      correlationId: command.correlationId,
      image: config.KUBERNETES_JOB_IMAGE,
      imagePullPolicy: config.KUBERNETES_IMAGE_PULL_POLICY,
      serviceAccountName: config.KUBERNETES_SERVICE_ACCOUNT,
      ttlSecondsAfterFinished: config.KUBERNETES_JOB_TTL_SECONDS,
      cpuRequest: command.execution?.cpuRequest || config.KUBERNETES_DEFAULT_CPU_REQUEST,
      cpuLimit: command.execution?.cpuLimit || config.KUBERNETES_DEFAULT_CPU_LIMIT,
      memoryRequest: command.execution?.memoryRequest || config.KUBERNETES_DEFAULT_MEMORY_REQUEST,
      memoryLimit: command.execution?.memoryLimit || config.KUBERNETES_DEFAULT_MEMORY_LIMIT,
      timeoutSeconds: command.execution?.timeoutSeconds || config.DEFAULT_EXECUTION_TIMEOUT,
      env,
      secretName: secretData ? secretName : undefined,
      labels: {
        'swarmdev.io/project-id': command.projectId,
      },
      annotations: {
        'swarmdev.io/created-at': command.createdAt,
      },
    };

    return { jobOptions, secretData, secretName: secretData ? secretName : undefined };
  }
}
