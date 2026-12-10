import { config } from '../../config/env.js';
import { executionStore, ExecutionStore } from './execution.store.js';
import { logger } from '../../utils/logger.js';

export interface AdmissionDecision {
  admitted: boolean;
  activeCount: number;
  maxConcurrency: number;
  reason?: string;
}

export class AdmissionController {
  private maxConcurrency: number;
  private store: ExecutionStore;

  constructor(
    maxConcurrency: number = config.MAX_CONCURRENT_AGENTS,
    store: ExecutionStore = executionStore
  ) {
    this.maxConcurrency = maxConcurrency;
    this.store = store;
  }

  /**
   * Evaluates if a new execution can be admitted immediately
   */
  public evaluate(executionId: string): AdmissionDecision {
    const activeCount = this.store.getActiveCount();

    if (activeCount >= this.maxConcurrency) {
      logger.warn(
        { executionId, activeCount, maxConcurrency: this.maxConcurrency },
        'Admission controller: execution throttled by concurrency limit'
      );
      return {
        admitted: false,
        activeCount,
        maxConcurrency: this.maxConcurrency,
        reason: `Maximum concurrent executions (${this.maxConcurrency}) reached. Active: ${activeCount}`,
      };
    }

    logger.debug(
      { executionId, activeCount, maxConcurrency: this.maxConcurrency },
      'Admission controller: execution admitted'
    );

    return {
      admitted: true,
      activeCount,
      maxConcurrency: this.maxConcurrency,
    };
  }

  /**
   * Set max concurrency dynamically
   */
  public setMaxConcurrency(limit: number): void {
    if (limit > 0) {
      this.maxConcurrency = limit;
      logger.info({ limit }, 'Admission controller max concurrency updated');
    }
  }

  public getMaxConcurrency(): number {
    return this.maxConcurrency;
  }
}

export const admissionController = new AdmissionController();
