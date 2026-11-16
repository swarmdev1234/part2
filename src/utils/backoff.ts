export interface RetryOptions {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  backoffFactor?: number;
  jitter?: boolean;
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {},
  shouldRetry: (error: unknown) => boolean = () => true
): Promise<T> {
  const {
    maxRetries = 3,
    initialDelayMs = 500,
    maxDelayMs = 10000,
    backoffFactor = 2,
    jitter = true,
  } = options;

  let attempt = 0;
  let delay = initialDelayMs;

  while (true) {
    try {
      return await operation();
    } catch (error) {
      attempt++;
      if (attempt > maxRetries || !shouldRetry(error)) {
        throw error;
      }

      // Calculate next delay with optional jitter
      const jitterFactor = jitter ? 0.75 + Math.random() * 0.5 : 1;
      const sleepTime = Math.min(delay * jitterFactor, maxDelayMs);

      await new Promise((resolve) => setTimeout(resolve, sleepTime));
      delay = Math.min(delay * backoffFactor, maxDelayMs);
    }
  }
}
