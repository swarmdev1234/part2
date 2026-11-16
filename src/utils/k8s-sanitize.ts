/**
 * Sanitizes an execution identifier into a valid Kubernetes DNS-1123 resource name.
 * Kubernetes job and resource names must:
 * - Contain at most 63 characters
 * - Contain only lowercase alphanumeric characters or '-'
 * - Start with an alphanumeric character
 * - End with an alphanumeric character
 */
export function sanitizeKubernetesName(prefix: string, identifier: string): string {
  const cleanPrefix = prefix
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/^-+|-+$/g, '');

  const cleanIdentifier = identifier
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/^-+|-+$/g, '');

  // Format: prefix-identifier
  let combined = `${cleanPrefix}-${cleanIdentifier}`;

  // Truncate to maximum 63 characters
  if (combined.length > 63) {
    // Keep prefix and truncate identifier
    const maxIdLen = 63 - cleanPrefix.length - 1;
    combined = `${cleanPrefix}-${cleanIdentifier.slice(0, Math.max(1, maxIdLen))}`;
  }

  // Ensure it doesn't end with a hyphen
  combined = combined.replace(/-+$/, '');

  // Fallback if empty
  if (!combined || combined.length === 0) {
    combined = `job-${Date.now()}`;
  }

  return combined;
}

/**
 * Returns deterministic Kubernetes Job name for an execution
 */
export function getJobNameForExecution(executionId: string): string {
  return sanitizeKubernetesName('swarmdev-agent', executionId);
}

/**
 * Returns deterministic Secret name for an execution
 */
export function getSecretNameForExecution(executionId: string): string {
  return sanitizeKubernetesName('swarmdev-secret', executionId);
}
