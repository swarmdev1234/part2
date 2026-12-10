import fs from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type {
  CodingAgent,
  AgentInput,
  AgentResult,
  AgentStatus,
  AgentConfiguration,
} from './agent.interface.js';
import { runCommand } from '../utils/process.js';
import { logger } from '../utils/logger.js';

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const MAX_TURNS = 15;
const MAX_FILE_CHARS = 32_000;
const MAX_SHELL_OUTPUT_CHARS = 12_000;
const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', 'coverage']);

const WORKSPACE_TOOLS = [
  {
    type: 'function' as const,
    name: 'list_files',
    description: 'List files and directories inside the repository workspace.',
    parameters: {
      type: 'object',
      properties: {
        relativePath: {
          type: 'string',
          description: 'Relative path inside the workspace (defaults to ".").',
        },
        maxDepth: {
          type: 'integer',
          description: 'Maximum directory depth to traverse (default 3, max 6).',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'read_file',
    description: 'Read a UTF-8 text file inside the repository workspace.',
    parameters: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description: 'Relative file path inside the workspace.',
        },
      },
      required: ['filePath'],
    },
  },
  {
    type: 'function' as const,
    name: 'write_file',
    description: 'Create or overwrite a UTF-8 file inside the repository workspace.',
    parameters: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description: 'Relative file path inside the workspace.',
        },
        content: {
          type: 'string',
          description: 'Complete file contents to write.',
        },
      },
      required: ['filePath', 'content'],
    },
  },
  {
    type: 'function' as const,
    name: 'edit_file',
    description: 'Replace an exact text snippet inside an existing workspace file.',
    parameters: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description: 'Relative file path inside the workspace.',
        },
        target: {
          type: 'string',
          description: 'Exact existing text to replace.',
        },
        replacement: {
          type: 'string',
          description: 'Replacement text.',
        },
      },
      required: ['filePath', 'target', 'replacement'],
    },
  },
  {
    type: 'function' as const,
    name: 'run_shell',
    description: 'Execute a shell command inside the repository workspace (e.g., tests, lint, build).',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'Shell command to run in the workspace directory.',
        },
      },
      required: ['command'],
    },
  },
];

export interface InteractionsClient {
  interactions: {
    create: (params: Record<string, unknown>) => Promise<InteractionResponse>;
  };
}

export interface InteractionStep {
  type: string;
  id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
}

export interface InteractionResponse {
  id?: string;
  output_text?: string | null;
  steps?: InteractionStep[];
}

export function resolveGeminiModel(requestedModel?: string): string {
  const model = (requestedModel || '').trim();
  if (!model) return DEFAULT_GEMINI_MODEL;

  const isLegacyOrNonGemini =
    model.startsWith('gpt-') ||
    model.startsWith('claude-') ||
    model.startsWith('gemini-1.') ||
    model.startsWith('gemini-2.') ||
    model === 'gemini-4-argon';

  if (isLegacyOrNonGemini) {
    logger.warn(
      { requestedModel: model, resolvedModel: DEFAULT_GEMINI_MODEL },
      'Substituting non-Gemini or deprecated model with gemini-4-hydrogen'
    );
    return DEFAULT_GEMINI_MODEL;
  }

  return model;
}

export class GeminiCodingAgent implements CodingAgent {
  private config: AgentConfiguration;
  private client: InteractionsClient;
  private currentStatus: AgentStatus = 'IDLE';
  private cancelled: boolean = false;

  constructor(config: AgentConfiguration, client?: InteractionsClient) {
    this.config = config;
    if (client) {
      this.client = client;
    } else {
      const apiKey =
        config.apiKey || process.env.MODEL_API_KEY || process.env.GEMINI_API_KEY || '';
      if (!apiKey) {
        throw new Error('GeminiCodingAgent requires MODEL_API_KEY or GEMINI_API_KEY');
      }
      this.client = new GoogleGenAI({ apiKey }) as unknown as InteractionsClient;
    }
  }

  public async getStatus(_agentId: string): Promise<AgentStatus> {
    return this.currentStatus;
  }

  public async cancel(_agentId: string): Promise<void> {
    logger.info('GeminiCodingAgent received cancellation request');
    this.cancelled = true;
  }

  public async execute(input: AgentInput): Promise<AgentResult> {
    const model = resolveGeminiModel(this.config.model);
    const log = logger.child({
      agentId: input.agentId,
      executionId: input.executionId,
      model,
      issueNumber: input.issueNumber,
    });

    const notify = async (msg: string) => {
      log.info({ stage: this.currentStatus }, `[GeminiCodingAgent] ${msg}`);
      if (input.onProgress) {
        await input.onProgress(msg);
      }
    };

    const systemInstruction = [
      'You are an autonomous software engineering agent working inside an isolated git repository workspace.',
      'Use the provided tools to inspect the repository, implement clean, minimal, production-quality changes that fulfill the task, and verify your changes (running tests/builds when available).',
      'Do not modify files outside the workspace. Only report changes you actually wrote and verified.',
    ].join(' ');

    const deadlineMs = Date.now() + this.config.timeoutSeconds * 1000;

    try {
      this.currentStatus = 'ANALYZING';
      await notify(`Initializing Gemini agent (${model})`);
      log.info(
        {
          taskType: input.taskType,
          taskTitle: input.taskTitle || null,
          workspaceDir: input.workspaceDir,
          timeoutSeconds: this.config.timeoutSeconds,
        },
        'Sending initial task prompt to Gemini Interactions API'
      );

      const initialPrompt = [
        `Task Type: ${input.taskType}`,
        input.issueNumber ? `Issue Number: #${input.issueNumber}` : '',
        input.taskTitle ? `Title: ${input.taskTitle}` : '',
        `Description: ${input.taskDescription}`,
        `Base Branch: ${input.baseBranch}`,
        `Target Branch: ${input.targetBranch}`,
        '',
        'Inspect the workspace using list_files / read_file, make the necessary edits, and run tests if available. Finish with a concise summary of what you changed and verified.',
      ]
        .filter(Boolean)
        .join('\n');

      let response = await this.createInteractionWithRetry({
        model,
        input: initialPrompt,
        system_instruction: systemInstruction,
        tools: WORKSPACE_TOOLS,
      });

      for (let turn = 0; turn < MAX_TURNS; turn++) {
        if (this.cancelled) {
          return this.cancelledResult();
        }
        if (Date.now() > deadlineMs) {
          throw new Error(`Gemini agent exceeded timeout of ${this.config.timeoutSeconds}s`);
        }

        const functionCalls = (response.steps ?? []).filter(
          (step): step is InteractionStep & { id: string; name: string } =>
            step.type === 'function_call' && Boolean(step.id) && Boolean(step.name)
        );

        log.info(
          {
            turn: turn + 1,
            interactionId: response.id,
            functionCallCount: functionCalls.length,
            toolNames: functionCalls.map((fc) => fc.name),
          },
          `Gemini interaction turn ${turn + 1} returned ${functionCalls.length} tool call(s)`
        );

        if (functionCalls.length === 0) {
          break;
        }

        this.currentStatus = 'CODING';
        const toolResults = [];
        for (const call of functionCalls) {
          if (this.cancelled) {
            return this.cancelledResult();
          }
          const toolTarget = this.describeToolCall(call.name, call.arguments || {});
          await notify(`Executing tool ${call.name}${toolTarget ? ` (${toolTarget})` : ''}`);
          const toolStartMs = Date.now();
          const result = await this.executeTool(
            input.workspaceDir,
            call.name,
            call.arguments || {}
          );
          log.info(
            {
              turn: turn + 1,
              tool: call.name,
              target: toolTarget,
              isError: Boolean(result.isError),
              outputChars: result.output.length,
              durationMs: Date.now() - toolStartMs,
            },
            `Tool ${call.name} ${result.isError ? 'failed' : 'completed'}`
          );
          toolResults.push({
            type: 'function_result',
            name: call.name,
            call_id: call.id,
            is_error: result.isError || undefined,
            result: result.output,
          });
        }

        response = await this.createInteractionWithRetry({
          model,
          previous_interaction_id: response.id,
          system_instruction: systemInstruction,
          tools: WORKSPACE_TOOLS,
          input: toolResults,
        });
      }

      if (this.cancelled) {
        return this.cancelledResult();
      }

      const modifiedFiles = await this.getModifiedFiles(input.workspaceDir);
      const testOutcome = await this.runRepositoryTests(input.workspaceDir, notify);

      this.currentStatus = 'COMPLETED';
      const summary =
        response.output_text?.trim() ||
        `Gemini (${model}) completed task. Modified ${modifiedFiles.length} file(s).`;

      log.info(
        {
          modifiedFiles,
          testsExecuted: testOutcome.executed,
          testsPassed: testOutcome.passed,
          summaryPreview: summary.slice(0, 300),
        },
        'GeminiCodingAgent finished execution'
      );

      return {
        status: 'COMPLETED',
        summary,
        testsExecuted: testOutcome.executed,
        testsPassed: testOutcome.passed,
        testsSummary: testOutcome.summary,
        modifiedFiles,
      };
    } catch (err) {
      this.currentStatus = 'FAILED';
      const message = (err as Error).message;
      log.error({ err: message }, 'GeminiCodingAgent execution failed');
      return {
        status: 'FAILED',
        summary: `Gemini agent error: ${message}`,
        testsExecuted: false,
        testsPassed: false,
        testsSummary: 'Tests not run due to agent failure',
        modifiedFiles: [],
        error: message,
      };
    }
  }

  private describeToolCall(name: string, args: Record<string, unknown>): string {
    switch (name) {
      case 'list_files':
        return typeof args.relativePath === 'string' ? args.relativePath : '.';
      case 'read_file':
      case 'write_file':
      case 'edit_file':
        return typeof args.filePath === 'string' ? args.filePath : '';
      case 'run_shell':
        return typeof args.command === 'string' ? args.command.slice(0, 80) : '';
      default:
        return '';
    }
  }

  private resolveSafePath(workspaceDir: string, relativePath: string): string {
    const root = path.resolve(workspaceDir);
    const resolved = path.resolve(root, relativePath || '.');
    if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
      throw new Error(`Path escapes workspace: ${relativePath}`);
    }
    return resolved;
  }

  private async executeTool(
    workspaceDir: string,
    name: string,
    args: Record<string, unknown>
  ): Promise<{ output: string; isError?: boolean }> {
    try {
      switch (name) {
        case 'list_files': {
          const rel = typeof args.relativePath === 'string' ? args.relativePath : '.';
          const maxDepth = Math.min(
            Math.max(typeof args.maxDepth === 'number' ? args.maxDepth : 3, 1),
            6
          );
          const startDir = this.resolveSafePath(workspaceDir, rel);
          const entries = await this.walkFiles(workspaceDir, startDir, maxDepth);
          return { output: entries.length > 0 ? entries.join('\n') : '(empty directory)' };
        }

        case 'read_file': {
          const filePath = String(args.filePath || '');
          const absPath = this.resolveSafePath(workspaceDir, filePath);
          const content = await fs.readFile(absPath, 'utf8');
          if (content.length > MAX_FILE_CHARS) {
            return {
              output: `${content.slice(0, MAX_FILE_CHARS)}\n\n... [truncated ${content.length - MAX_FILE_CHARS} chars]`,
            };
          }
          return { output: content };
        }

        case 'write_file': {
          const filePath = String(args.filePath || '');
          const content = String(args.content ?? '');
          const absPath = this.resolveSafePath(workspaceDir, filePath);
          await fs.mkdir(path.dirname(absPath), { recursive: true });
          await fs.writeFile(absPath, content, 'utf8');
          return { output: `Wrote ${content.length} chars to ${filePath}` };
        }

        case 'edit_file': {
          const filePath = String(args.filePath || '');
          const target = String(args.target ?? '');
          const replacement = String(args.replacement ?? '');
          if (!target) {
            return { output: 'edit_file requires a non-empty target string', isError: true };
          }
          const absPath = this.resolveSafePath(workspaceDir, filePath);
          const existing = await fs.readFile(absPath, 'utf8');
          if (!existing.includes(target)) {
            return { output: `Target snippet not found in ${filePath}`, isError: true };
          }
          const updated = existing.replace(target, replacement);
          await fs.writeFile(absPath, updated, 'utf8');
          return { output: `Updated ${filePath}` };
        }

        case 'run_shell': {
          const command = String(args.command || '');
          if (!command.trim()) {
            return { output: 'run_shell requires a non-empty command', isError: true };
          }
          const res = await runCommand('sh', ['-c', command], {
            cwd: workspaceDir,
            timeoutMs: 60_000,
          });
          const combined = `exitCode=${res.exitCode}\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`;
          return {
            output: combined.slice(0, MAX_SHELL_OUTPUT_CHARS),
            isError: res.exitCode !== 0,
          };
        }

        default:
          return { output: `Unknown tool: ${name}`, isError: true };
      }
    } catch (err) {
      return { output: (err as Error).message, isError: true };
    }
  }

  private async walkFiles(
    workspaceDir: string,
    currentDir: string,
    remainingDepth: number
  ): Promise<string[]> {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    const results: string[] = [];

    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(workspaceDir, fullPath);
      if (entry.isDirectory()) {
        results.push(`${relPath}/`);
        if (remainingDepth > 1) {
          const nested = await this.walkFiles(workspaceDir, fullPath, remainingDepth - 1);
          results.push(...nested);
        }
      } else {
        results.push(relPath);
      }
    }

    return results.sort();
  }

  private async getModifiedFiles(workspaceDir: string): Promise<string[]> {
    try {
      const statusRes = await runCommand('git', ['status', '--porcelain'], { cwd: workspaceDir });
      return statusRes.stdout
        .split('\n')
        .map((line) => line.trimEnd())
        .filter((line) => line.length > 3)
        .map((line) => line.slice(3).trim());
    } catch {
      return [];
    }
  }

  private async runRepositoryTests(
    workspaceDir: string,
    notify: (msg: string) => Promise<void>
  ): Promise<{ executed: boolean; passed: boolean; summary: string }> {
    this.currentStatus = 'TESTING';
    try {
      const pkgPath = path.join(workspaceDir, 'package.json');
      const rawPkg = await fs.readFile(pkgPath, 'utf8');
      const pkg = JSON.parse(rawPkg) as { scripts?: Record<string, string> };
      if (!pkg.scripts?.test) {
        return { executed: false, passed: false, summary: 'No npm test script found' };
      }

      await notify('Running repository test suite');
      const testRun = await runCommand('npm', ['test'], {
        cwd: workspaceDir,
        timeoutMs: 60_000,
      });
      const passed = testRun.exitCode === 0;
      return {
        executed: true,
        passed,
        summary: passed
          ? 'Repository test suite passed'
          : `Repository test suite failed with exit code ${testRun.exitCode}`,
      };
    } catch {
      return { executed: false, passed: false, summary: 'No automated test suite detected' };
    }
  }

  private async createInteractionWithRetry(
    params: Record<string, unknown>,
    maxRetries: number = 2
  ): Promise<InteractionResponse> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await this.client.interactions.create(params);
      } catch (err) {
        lastError = err;
        const msg = (err as Error).message || '';
        const isTransient = /\b(429|503|UNAVAILABLE|RESOURCE_EXHAUSTED)\b/i.test(msg);
        if (!isTransient || attempt === maxRetries || this.cancelled) {
          throw err;
        }
        const delayMs = 1500 * Math.pow(2, attempt);
        logger.warn({ attempt: attempt + 1, delayMs, err: msg }, 'Transient Gemini API error; retrying');
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    throw lastError;
  }

  private cancelledResult(): AgentResult {
    return {
      status: 'CANCELLED',
      summary: 'Gemini agent execution was cancelled',
      testsExecuted: false,
      testsPassed: false,
      testsSummary: 'Tests skipped due to cancellation',
      modifiedFiles: [],
    };
  }
}
