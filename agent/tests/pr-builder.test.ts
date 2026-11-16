import { describe, it, expect } from 'vitest';
import { PullRequestService } from '../src/github/pr.service.js';

describe('PullRequestService', () => {
  it('generates a formatted Pull Request in mock mode', async () => {
    const outcome = await PullRequestService.createPullRequest({
      owner: 'octocat',
      repo: 'hello-world',
      baseBranch: 'main',
      targetBranch: 'swarmdev/agent-42',
      taskTitle: 'Fix auth session bug',
      taskDescription: 'Resolve memory leak in session cleanup',
      issueNumber: 99,
      commitSha: 'a1b2c3d4e5f6',
      testsSummary: 'All 15 test suites passed',
      agentSummary: 'Added periodic timer cleanup to session store',
      isMockMode: true,
    });

    expect(outcome.number).toBeGreaterThan(0);
    expect(outcome.url).toContain('https://github.com/octocat/hello-world/pull/');
    expect(outcome.title).toBe('[SwarmDev] Fix auth session bug');
    expect(outcome.targetBranch).toBe('swarmdev/agent-42');
    expect(outcome.commitSha).toBe('a1b2c3d4e5f6');
  });
});
