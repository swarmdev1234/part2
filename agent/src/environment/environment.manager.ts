import fs from 'node:fs/promises';
import { runCommand } from '../utils/process.js';
import { logger } from '../utils/logger.js';

export type ProjectType = 'nodejs' | 'python' | 'go' | 'rust' | 'generic';

export class EnvironmentManager {
  private workspaceDir: string;

  constructor(workspaceDir: string) {
    this.workspaceDir = workspaceDir;
  }

  /**
   * Detect project type by inspecting files in the workspace
   */
  public async detectProjectType(): Promise<ProjectType> {
    try {
      const files = await fs.readdir(this.workspaceDir);

      if (files.includes('package.json')) return 'nodejs';
      if (files.includes('requirements.txt') || files.includes('pyproject.toml') || files.includes('Pipfile'))
        return 'python';
      if (files.includes('go.mod')) return 'go';
      if (files.includes('Cargo.toml')) return 'rust';
    } catch (err) {
      logger.warn({ err }, 'Error reading workspace directory during project detection');
    }

    return 'generic';
  }

  /**
   * Setup repository dependencies based on detected project type
   */
  public async setupDependencies(timeoutMs: number = 180000): Promise<void> {
    const projectType = await this.detectProjectType();
    logger.info({ projectType }, `Setting up repository dependencies for ${projectType} project`);

    try {
      switch (projectType) {
        case 'nodejs': {
          const files = await fs.readdir(this.workspaceDir);
          if (files.includes('package-lock.json')) {
            await runCommand('npm', ['ci', '--ignore-scripts'], {
              cwd: this.workspaceDir,
              timeoutMs,
            }).catch(() => runCommand('npm', ['install', '--ignore-scripts'], { cwd: this.workspaceDir, timeoutMs }));
          } else {
            await runCommand('npm', ['install', '--ignore-scripts'], {
              cwd: this.workspaceDir,
              timeoutMs,
            });
          }
          logger.info({ projectType }, 'Node.js dependency installation finished');
          break;
        }

        case 'python': {
          const files = await fs.readdir(this.workspaceDir);
          if (files.includes('requirements.txt')) {
            await runCommand('pip', ['install', '-r', 'requirements.txt'], {
              cwd: this.workspaceDir,
              timeoutMs,
            });
          }
          break;
        }

        case 'go': {
          await runCommand('go', ['mod', 'download'], { cwd: this.workspaceDir, timeoutMs });
          break;
        }

        case 'rust': {
          await runCommand('cargo', ['fetch'], { cwd: this.workspaceDir, timeoutMs });
          break;
        }

        case 'generic':
        default:
          logger.info('Generic or undetected project type; skipping package installation');
          break;
      }
    } catch (err) {
      logger.warn({ err }, 'Dependency installation encountered an error (continuing with existing environment)');
    }
  }
}
