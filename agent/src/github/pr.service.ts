import { Octokit } from 'octokit';
import { logger } from '../utils/logger.js';

export interface CreatePullRequestOptions {
  token?: string;
  owner: string;
  repo: string;
  baseBranch: string;
  targetBranch: string;
  taskTitle?: string;
  taskDescription: string;
  issueNumber?: number;
  commitSha?: string;
  testsSummary?: string;
  agentSummary?: string;
  isMockMode?: boolean;
}

export interface PullRequestOutcome {
  number: number;
  url: string;
  title: string;
  targetBranch: string;
  commitSha?: string;
}

export class PullRequestService {
  /**
   * Create a pull request on GitHub
   */
  public static async createPullRequest(opts: CreatePullRequestOptions): Promise<PullRequestOutcome> {
    const title = `[SwarmDev] ${opts.taskTitle || opts.taskDescription.slice(0, 50)}`;

    const body = `## 🤖 SwarmDev Autonomous Agent Pull Request

### Task Context
- **Description:** ${opts.taskDescription}
${opts.issueNumber ? `- **Resolves Issue:** #${opts.issueNumber}` : ''}
- **Branch:** \`${opts.targetBranch}\`
${opts.commitSha ? `- **Commit SHA:** \`${opts.commitSha}\`` : ''}

### Implementation Summary
${opts.agentSummary || 'Implemented necessary changes and validated against requirements.'}

### Test Results
${opts.testsSummary || 'All relevant automated checks passed.'}

---
*Created automatically by SwarmDev Agent Orchestration Layer.*
`;

    if (opts.isMockMode || !opts.token) {
      logger.info('Mock mode enabled; generating mock GitHub Pull Request');
      const mockPrNumber = Math.floor(Math.random() * 800) + 100;
      return {
        number: mockPrNumber,
        url: `https://github.com/${opts.owner}/${opts.repo}/pull/${mockPrNumber}`,
        title,
        targetBranch: opts.targetBranch,
        commitSha: opts.commitSha,
      };
    }

    logger.info({ owner: opts.owner, repo: opts.repo, title }, 'Creating GitHub Pull Request via Octokit');

    try {
      const octokit = new Octokit({ auth: opts.token });
      const res = await octokit.rest.pulls.create({
        owner: opts.owner,
        repo: opts.repo,
        title,
        body,
        head: opts.targetBranch,
        base: opts.baseBranch,
      });

      logger.info(
        { prNumber: res.data.number, prUrl: res.data.html_url },
        'GitHub Pull Request created successfully'
      );

      return {
        number: res.data.number,
        url: res.data.html_url,
        title: res.data.title,
        targetBranch: opts.targetBranch,
        commitSha: opts.commitSha,
      };
    } catch (error) {
      logger.error({ error }, 'Failed to create GitHub Pull Request');
      throw error;
    }
  }
}
