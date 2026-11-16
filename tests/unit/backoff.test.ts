import { describe, it, expect, vi } from 'vitest';
import { withRetry } from '../../src/utils/backoff.js';

describe('withRetry Utility', () => {
  it('returns value immediately on successful operation', async () => {
    const op = vi.fn().mockResolvedValue('success');
    const result = await withRetry(op, { maxRetries: 3 });

    expect(result).toBe('success');
    expect(op).toHaveBeenCalledTimes(1);
  });

  it('retries on failure and succeeds on subsequent attempt', async () => {
    const op = vi
      .fn()
      .mockRejectedValueOnce(new Error('transient error 1'))
      .mockResolvedValue('success on retry');

    const result = await withRetry(op, {
      maxRetries: 2,
      initialDelayMs: 10,
      jitter: false,
    });

    expect(result).toBe('success on retry');
    expect(op).toHaveBeenCalledTimes(2);
  });

  it('throws error after exhausting max retries', async () => {
    const op = vi.fn().mockRejectedValue(new Error('persistent failure'));

    await expect(
      withRetry(op, { maxRetries: 2, initialDelayMs: 10, jitter: false })
    ).rejects.toThrow('persistent failure');

    expect(op).toHaveBeenCalledTimes(3);
  });
});
