import { describe, it, expect } from 'vitest';
import { LifecycleService } from '../../src/modules/lifecycle/lifecycle.service.js';

describe('Execution Lifecycle State Machine', () => {
  it('permits valid linear progression', () => {
    expect(LifecycleService.canTransition('CREATED', 'QUEUED')).toBe(true);
    expect(LifecycleService.canTransition('QUEUED', 'PROVISIONING')).toBe(true);
    expect(LifecycleService.canTransition('PROVISIONING', 'STARTING')).toBe(true);
    expect(LifecycleService.canTransition('STARTING', 'RUNNING')).toBe(true);
    expect(LifecycleService.canTransition('RUNNING', 'COMPLETED')).toBe(true);
  });

  it('permits valid failure and cancellation transitions', () => {
    expect(LifecycleService.canTransition('PROVISIONING', 'FAILED')).toBe(true);
    expect(LifecycleService.canTransition('RUNNING', 'FAILED')).toBe(true);
    expect(LifecycleService.canTransition('RUNNING', 'CANCELLED')).toBe(true);
    expect(LifecycleService.canTransition('RUNNING', 'TIMED_OUT')).toBe(true);
  });

  it('rejects illegal transitions', () => {
    expect(LifecycleService.canTransition('CREATED', 'COMPLETED')).toBe(false);
    expect(LifecycleService.canTransition('COMPLETED', 'RUNNING')).toBe(false);
    expect(LifecycleService.canTransition('FAILED', 'RUNNING')).toBe(false);
    expect(LifecycleService.canTransition('CANCELLED', 'STARTING')).toBe(false);
  });

  it('allows same-state idempotent transitions', () => {
    expect(LifecycleService.canTransition('RUNNING', 'RUNNING')).toBe(true);
    expect(LifecycleService.canTransition('COMPLETED', 'COMPLETED')).toBe(true);
  });

  it('correctly identifies terminal and active states', () => {
    expect(LifecycleService.isTerminal('COMPLETED')).toBe(true);
    expect(LifecycleService.isTerminal('FAILED')).toBe(true);
    expect(LifecycleService.isTerminal('CANCELLED')).toBe(true);
    expect(LifecycleService.isTerminal('TIMED_OUT')).toBe(true);
    expect(LifecycleService.isTerminal('RUNNING')).toBe(false);

    expect(LifecycleService.isActive('RUNNING')).toBe(true);
    expect(LifecycleService.isActive('PROVISIONING')).toBe(true);
    expect(LifecycleService.isActive('STARTING')).toBe(true);
    expect(LifecycleService.isActive('COMPLETED')).toBe(false);
  });
});
