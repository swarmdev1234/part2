export type ErrorCode =
  | 'INVALID_COMMAND'
  | 'DUPLICATE_COMMAND'
  | 'QUEUE_CONNECTION_ERROR'
  | 'KUBERNETES_API_ERROR'
  | 'JOB_CREATION_FAILED'
  | 'POD_START_FAILED'
  | 'IMAGE_PULL_FAILED'
  | 'CREDENTIAL_RETRIEVAL_FAILED'
  | 'REPOSITORY_CLONE_FAILED'
  | 'CODING_AGENT_FAILED'
  | 'TEST_EXECUTION_FAILED'
  | 'GITHUB_OPERATION_FAILED'
  | 'PULL_REQUEST_CREATION_FAILED'
  | 'MONITORING_DELIVERY_FAILED'
  | 'EXECUTION_TIMEOUT'
  | 'EXECUTION_CANCELLED'
  | 'RESOURCE_LIMIT_EXCEEDED'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    code: ErrorCode,
    message: string,
    statusCode = 500,
    details?: unknown,
    isOperational = true
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = isOperational;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class InvalidCommandError extends AppError {
  constructor(message: string, details?: unknown) {
    super('INVALID_COMMAND', message, 400, details);
  }
}

export class DuplicateCommandError extends AppError {
  constructor(message: string, details?: unknown) {
    super('DUPLICATE_COMMAND', message, 409, details);
  }
}

export class CredentialError extends AppError {
  constructor(message: string, details?: unknown) {
    super('CREDENTIAL_RETRIEVAL_FAILED', message, 502, details);
  }
}

export class KubernetesError extends AppError {
  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(code, message, 500, details);
  }
}

export class MonitoringError extends AppError {
  constructor(message: string, details?: unknown) {
    super('MONITORING_DELIVERY_FAILED', message, 502, details);
  }
}

export class ExecutionTimeoutError extends AppError {
  constructor(message: string, details?: unknown) {
    super('EXECUTION_TIMEOUT', message, 408, details);
  }
}

export class ExecutionCancelledError extends AppError {
  constructor(message: string, details?: unknown) {
    super('EXECUTION_CANCELLED', message, 499, details);
  }
}
