import type { CodingAgent, AgentInput, AgentResult, AgentStatus, AgentConfiguration } from './agent.interface.js';
import { runCommand } from '../utils/process.js';
import { logger } from '../utils/logger.js';

export class CliCodingAgent implements CodingAgent {
  private config: AgentConfiguration;
  private currentStatus: AgentStatus = 'IDLE';
  private cancelled: boolean = false;

  constructor(config: AgentConfiguration) {
    this.config = config;
  }

  public async getStatus(_agentId: string): Promise<AgentStatus> {
    return this.currentStatus;
  }

  public async cancel(_agentId: string): Promise<void> {
    logger.info('CliCodingAgent received cancellation request');
    this.cancelled = true;
  }

  public async execute(input: AgentInput): Promise<AgentResult> {
    const notify = async (msg: string) => {
      logger.info(`[CliCodingAgent] ${msg}`);
      if (input.onProgress) {
        await input.onProgress(msg);
      }
    };

    if (!this.config.command) {
      throw new Error('No CLI command configured for CliCodingAgent');
    }

    this.currentStatus = 'ANALYZING';
    await notify(`Initializing CLI agent (${this.config.provider} - ${this.config.model})`);

    try {
      this.currentStatus = 'CODING';
      await notify(`Executing coding task with CLI command: ${this.config.command}`);

      // Parse command string into binary and arguments
      const parts = this.config.command.split(' ');
      const binary = parts[0];
      const args = [...parts.slice(1), `--prompt=${input.taskDescription}`];

      const env: NodeJS.ProcessEnv = {
        ...process.env,
        MODEL_NAME: this.config.model,
      };

      if (this.config.apiKey) {
        env.API_KEY = this.config.apiKey;
      }

      const res = await runCommand(binary, args, {
        cwd: input.workspaceDir,
        env,
        timeoutMs: this.config.timeoutSeconds * 1000,
      });

      logger.info(
        { binary, exitCode: res.exitCode, durationMs: res.durationMs },
        `CLI coding agent process exited with code ${res.exitCode}`
      );

      if (this.cancelled) {
        return {
          status: 'CANCELLED',
          summary: 'CLI agent execution was cancelled',
          testsExecuted: false,
          testsPassed: false,
          testsSummary: 'Tests cancelled',
          modifiedFiles: [],
        };
      }

      // Check git status to discover modified files
      const statusRes = await runCommand('git', ['status', '--porcelain'], { cwd: input.workspaceDir });
      const modifiedFiles = statusRes.stdout
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0)
        .map((l) => l.slice(3).trim());

      // Run tests if npm test or pytest exists
      this.currentStatus = 'TESTING';
      await notify('Executing repository test suite');

      let testsExecuted = false;
      let testsPassed = false;
      let testsSummary = 'No automated test suite detected';

      try {
        const testRun = await runCommand('npm', ['test'], { cwd: input.workspaceDir, timeoutMs: 60000 });
        testsExecuted = true;
        testsPassed = testRun.exitCode === 0;
        testsSummary = testsPassed ? 'Test suite passed' : `Test suite failed with exit code ${testRun.exitCode}`;
      } catch {
        // Fallback or no test script
      }

      this.currentStatus = 'COMPLETED';
      return {
        status: res.exitCode === 0 ? 'COMPLETED' : 'FAILED',
        summary: `CLI Agent finished with exit code ${res.exitCode}. Output snippet: ${res.stdout.slice(-200)}`,
        testsExecuted,
        testsPassed,
        testsSummary,
        modifiedFiles,
      };
    } catch (err) {
      this.currentStatus = 'FAILED';
      logger.error({ err }, 'CliCodingAgent execution failed');
      return {
        status: 'FAILED',
        summary: `CLI agent error: ${(err as Error).message}`,
        testsExecuted: false,
        testsPassed: false,
        testsSummary: 'Tests not run due to error',
        modifiedFiles: [],
        error: (err as Error).message,
      };
    }
  }
}
