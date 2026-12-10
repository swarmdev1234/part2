import { spawn } from 'node:child_process';
import { logger } from './logger.js';

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
}

export interface RunCommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  maskTokens?: string[];
}

export async function runCommand(
  command: string,
  args: string[],
  options: RunCommandOptions = {}
): Promise<CommandResult> {
  const { cwd = process.cwd(), env = process.env, timeoutMs = 60000, maskTokens = [] } = options;

  const startTime = Date.now();

  const sanitizeStr = (str: string) => {
    let res = str;
    for (const token of maskTokens) {
      if (token && token.length > 3) {
        res = res.replaceAll(token, '[REDACTED]');
      }
    }
    return res;
  };

  logger.debug({ cmd: sanitizeStr(`${command} ${args.join(' ')}`), cwd }, 'Executing command');

  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 2000);
    }, timeoutMs);

    child.stdout?.on('data', (data) => {
      stdout += data.toString();
    });

    child.stderr?.on('data', (data) => {
      stderr += data.toString();
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Failed to start command ${command}: ${err.message}`));
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      const durationMs = Date.now() - startTime;

      if (timedOut) {
        reject(
          new Error(`Command ${command} timed out after ${timeoutMs}ms`)
        );
        return;
      }

      const sanitizedStdout = sanitizeStr(stdout);
      const sanitizedStderr = sanitizeStr(stderr);
      const exitCode = code ?? -1;

      logger.debug(
        {
          cmd: sanitizeStr(`${command} ${args.join(' ')}`),
          exitCode,
          durationMs,
          stdoutBytes: sanitizedStdout.length,
          stderrBytes: sanitizedStderr.length,
        },
        `Command ${command} exited with code ${exitCode} in ${durationMs}ms`
      );

      resolve({
        stdout: sanitizedStdout,
        stderr: sanitizedStderr,
        exitCode,
        durationMs,
      });
    });
  });
}
