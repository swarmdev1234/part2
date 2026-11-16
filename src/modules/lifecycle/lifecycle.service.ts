import type { ExecutionLifecycleState } from '../../interfaces/execution.interface.js';
import { logger } from '../../utils/logger.js';

/**
 * Valid state transitions for SwarmDev Agent executions:
 *
 * CREATED -> QUEUED -> PROVISIONING -> STARTING -> RUNNING -> COMPLETED
 *                                                          -> FAILED
 *                                                          -> CANCELLED
 *                                                          -> TIMED_OUT
 */
const ALLOWED_TRANSITIONS: Record<ExecutionLifecycleState, ExecutionLifecycleState[]> = {
  CREATED: ['QUEUED', 'PROVISIONING', 'FAILED', 'CANCELLED'],
  QUEUED: ['PROVISIONING', 'CANCELLED', 'FAILED'],
  PROVISIONING: ['STARTING', 'FAILED', 'CANCELLED', 'TIMED_OUT'],
  STARTING: ['RUNNING', 'FAILED', 'CANCELLED', 'TIMED_OUT'],
  RUNNING: ['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'],
  COMPLETED: [], // Terminal
  FAILED: [],    // Terminal
  CANCELLED: [], // Terminal
  TIMED_OUT: [], // Terminal
};

export class LifecycleService {
  /**
   * Check if a state transition is permitted
   */
  public static canTransition(
    currentState: ExecutionLifecycleState,
    targetState: ExecutionLifecycleState
  ): boolean {
    if (currentState === targetState) {
      return true; // Idempotent same-state
    }
    const allowed = ALLOWED_TRANSITIONS[currentState] || [];
    return allowed.includes(targetState);
  }

  /**
   * Validate transition and return whether it succeeded
   */
  public static validateTransition(
    executionId: string,
    currentState: ExecutionLifecycleState,
    targetState: ExecutionLifecycleState
  ): boolean {
    if (!this.canTransition(currentState, targetState)) {
      logger.warn(
        { executionId, currentState, targetState },
        `Illegal lifecycle transition attempted: ${currentState} -> ${targetState}`
      );
      return false;
    }
    return true;
  }

  /**
   * Check if state is terminal
   */
  public static isTerminal(state: ExecutionLifecycleState): boolean {
    return ['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(state);
  }

  /**
   * Check if state is active (workload running or starting)
   */
  public static isActive(state: ExecutionLifecycleState): boolean {
    return ['PROVISIONING', 'STARTING', 'RUNNING'].includes(state);
  }
}
