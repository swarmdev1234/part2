import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  GeminiCodingAgent,
  resolveGeminiModel,
  type InteractionsClient,
} from '../src/coding-agent/gemini-coding-agent.js';
import { AgentFactory } from '../src/coding-agent/agent.factory.js';

describe('GeminiCodingAgent & AgentFactory', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'swarmdev-gemini-test-'));
    await fs.writeFile(
      path.join(tempDir, 'package.json'),
      JSON.stringify({ name: 'sample', scripts: { test: 'node -e "process.exit(0)"' } }),
      'utf8'
    );
    await fs.writeFile(path.join(tempDir, 'index.ts'), 'export const value = 1;\n', 'utf8');
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  });

  it('substitutes non-Gemini or legacy models with gemini-4-hydrogen', () => {
    expect(resolveGeminiModel('gpt-4o')).toBe('gemini-4-hydrogen');
    expect(resolveGeminiModel('gemini-2.5-pro')).toBe('gemini-4-hydrogen');
    expect(resolveGeminiModel('gemini-4-carbon')).toBe('gemini-4-carbon');
  });

  it('selects GeminiCodingAgent in real mode when provider is gemini', () => {
    const agent = AgentFactory.createAgent(
      {
        provider: 'gemini',
        model: 'gemini-4-hydrogen',
        timeoutSeconds: 120,
        apiKey: 'test-key-123',
      },
      'real'
    );
    expect(agent).toBeInstanceOf(GeminiCodingAgent);
  });

  it('executes tool-calling loop, edits workspace files, and blocks path traversal', async () => {
    const calls: Array<Record<string, unknown>> = [];
    let turn = 0;

    const fakeClient: InteractionsClient = {
      interactions: {
        create: async (params) => {
          calls.push(params);
          turn += 1;

          if (turn === 1) {
            return {
              id: 'int_1',
              steps: [
                {
                  type: 'function_call',
                  id: 'fc_1',
                  name: 'list_files',
                  arguments: { relativePath: '.' },
                },
                {
                  type: 'function_call',
                  id: 'fc_2',
                  name: 'read_file',
                  arguments: { filePath: '../secret.txt' },
                },
              ],
            };
          }

          if (turn === 2) {
            return {
              id: 'int_2',
              steps: [
                {
                  type: 'function_call',
                  id: 'fc_3',
                  name: 'edit_file',
                  arguments: {
                    filePath: 'index.ts',
                    target: 'export const value = 1;',
                    replacement: 'export const value = 42;',
                  },
                },
              ],
            };
          }

          return {
            id: 'int_3',
            output_text: 'Updated value to 42 and verified tests.',
            steps: [],
          };
        },
      },
    };

    const agent = new GeminiCodingAgent(
      {
        provider: 'gemini',
        model: 'gemini-4-hydrogen',
        timeoutSeconds: 60,
        apiKey: 'fake-key',
      },
      fakeClient
    );

    const progress: string[] = [];
    const result = await agent.execute({
      agentId: 'agent_gem_1',
      executionId: 'exec_gem_1',
      workspaceDir: tempDir,
      taskType: 'CUSTOM_TASK',
      taskTitle: 'Update value to 42',
      taskDescription: 'Change value in index.ts from 1 to 42',
      baseBranch: 'main',
      targetBranch: 'swarmdev/gem-1',
      onProgress: async (msg) => {
        progress.push(msg);
      },
    });

    expect(result.status).toBe('COMPLETED');
    expect(result.summary).toBe('Updated value to 42 and verified tests.');
    expect(result.testsExecuted).toBe(true);
    expect(result.testsPassed).toBe(true);
    expect(progress.length).toBeGreaterThanOrEqual(2);

    const updatedContent = await fs.readFile(path.join(tempDir, 'index.ts'), 'utf8');
    expect(updatedContent).toBe('export const value = 42;\n');

    // Verify path traversal error was reported back to Gemini via function_result
    const secondCallInput = calls[1].input as Array<{
      type: string;
      call_id: string;
      is_error?: boolean;
      result: string;
    }>;
    const traversalResult = secondCallInput.find((r) => r.call_id === 'fc_2');
    expect(traversalResult?.is_error).toBe(true);
    expect(traversalResult?.result).toContain('Path escapes workspace');
  });
});
