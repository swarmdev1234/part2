import { runCommand } from '../utils/process.js';
import { logger } from '../utils/logger.js';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface GitServiceOptions {
  workspaceDir: string;
  token?: string;
  repoFullName: string;
  baseBranch: string;
  targetBranch: string;
  isMockMode?: boolean;
}

export class GitService {
  private opts: GitServiceOptions;

  constructor(opts: GitServiceOptions) {
    this.opts = opts;
  }

  /**
   * Clone the repository or initialize a local mock repository
   */
  public async cloneRepository(): Promise<void> {
    logger.info({ repo: this.opts.repoFullName, target: this.opts.workspaceDir }, 'Setting up repository workspace');

    // Ensure workspace directory exists
    await fs.mkdir(this.opts.workspaceDir, { recursive: true });

    if (this.opts.isMockMode || !this.opts.token) {
      logger.info('Initializing mock repository environment');
      await this.initMockRepository();
      return;
    }

    // Authenticated clone URL using GitHub installation token
    const cloneUrl = `https://x-access-token:${this.opts.token}@github.com/${this.opts.repoFullName}.git`;

    const maskTokens = this.opts.token ? [this.opts.token] : [];

    logger.info('Cloning repository from GitHub');
    await runCommand('git', ['clone', '--depth', '50', cloneUrl, '.'], {
      cwd: this.opts.workspaceDir,
      maskTokens,
      timeoutMs: 120000,
    });

    // Configure git committer identity
    await runCommand('git', ['config', 'user.name', 'SwarmDev Agent'], { cwd: this.opts.workspaceDir });
    await runCommand('git', ['config', 'user.email', 'agent@swarmdev.io'], { cwd: this.opts.workspaceDir });
  }

  /**
   * Create target branch from base branch
   */
  public async setupBranch(): Promise<void> {
    logger.info(
      { baseBranch: this.opts.baseBranch, targetBranch: this.opts.targetBranch },
      'Checking out base branch and creating target branch'
    );

    await runCommand('git', ['checkout', this.opts.baseBranch], { cwd: this.opts.workspaceDir }).catch(() => {});
    await runCommand('git', ['checkout', '-b', this.opts.targetBranch], { cwd: this.opts.workspaceDir });
  }

  /**
   * Commit all modified and created files
   */
  public async commitChanges(message: string): Promise<string> {
    logger.info({ message }, 'Committing changes to git');

    await runCommand('git', ['add', '-A'], { cwd: this.opts.workspaceDir });

    // Check if there are changes to commit
    const status = await runCommand('git', ['status', '--porcelain'], { cwd: this.opts.workspaceDir });
    if (!status.stdout.trim()) {
      logger.warn('No file changes detected to commit');
    } else {
      await runCommand('git', ['commit', '-m', message], { cwd: this.opts.workspaceDir });
    }

    const shaResult = await runCommand('git', ['rev-parse', 'HEAD'], { cwd: this.opts.workspaceDir });
    const commitSha = shaResult.stdout.trim();
    logger.info({ commitSha, branch: this.opts.targetBranch }, 'Git changes committed');
    return commitSha;
  }

  /**
   * Push branch to remote
   */
  public async pushBranch(): Promise<void> {
    if (this.opts.isMockMode || !this.opts.token) {
      logger.info('Mock mode enabled; skipping remote git push');
      return;
    }

    logger.info({ branch: this.opts.targetBranch, repo: this.opts.repoFullName }, 'Pushing branch to remote');
    const maskTokens = this.opts.token ? [this.opts.token] : [];

    await runCommand('git', ['push', '-u', 'origin', this.opts.targetBranch], {
      cwd: this.opts.workspaceDir,
      maskTokens,
      timeoutMs: 60000,
    });
    logger.info({ branch: this.opts.targetBranch }, 'Successfully pushed branch to remote');
  }

  /**
   * Helper to initialize a mock git repository for testing and mock mode
   */
  private async initMockRepository(): Promise<void> {
    await runCommand('git', ['init', '-b', this.opts.baseBranch], { cwd: this.opts.workspaceDir });
    await runCommand('git', ['config', 'user.name', 'SwarmDev Agent'], { cwd: this.opts.workspaceDir });
    await runCommand('git', ['config', 'user.email', 'agent@swarmdev.io'], { cwd: this.opts.workspaceDir });

    // Create a sample package.json and README.md
    const packageJson = {
      name: 'sample-project',
      version: '1.0.0',
      scripts: {
        test: 'echo "All tests passed"',
      },
    };

    await fs.writeFile(
      path.join(this.opts.workspaceDir, 'package.json'),
      JSON.stringify(packageJson, null, 2)
    );
    await fs.writeFile(
      path.join(this.opts.workspaceDir, 'README.md'),
      '# Sample Project\nInitial baseline repository.'
    );

    await runCommand('git', ['add', '-A'], { cwd: this.opts.workspaceDir });
    await runCommand('git', ['commit', '-m', 'chore: initial repository scaffold'], {
      cwd: this.opts.workspaceDir,
    });
  }
}
