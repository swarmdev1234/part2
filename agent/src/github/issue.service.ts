import { Octokit } from 'octokit';
import { logger } from '../utils/logger.js';

export interface GitHubIssueContext {
  title: string;
  body: string;
  labels: string[];
  comments: string[];
}

export class IssueService {
  /**
   * Fetch issue details and comments from GitHub when running against a real repository.
   */
  public static async fetchIssueContext(
    token: string,
    owner: string,
    repo: string,
    issueNumber: number
  ): Promise<GitHubIssueContext | null> {
    if (!token) return null;

    try {
      const octokit = new Octokit({ auth: token });
      const [issueRes, commentsRes] = await Promise.all([
        octokit.rest.issues.get({
          owner,
          repo,
          issue_number: issueNumber,
        }),
        octokit.rest.issues.listComments({
          owner,
          repo,
          issue_number: issueNumber,
          per_page: 20,
        }),
      ]);

      const labels = (issueRes.data.labels || [])
        .map((l) => (typeof l === 'string' ? l : l.name || ''))
        .filter(Boolean);

      const comments = (commentsRes.data || [])
        .map((c) => {
          const author = c.user?.login || 'unknown';
          const body = (c.body || '').trim();
          return body ? `@${author}: ${body}` : '';
        })
        .filter(Boolean);

      logger.info(
        {
          owner,
          repo,
          issueNumber,
          title: issueRes.data.title || '',
          state: issueRes.data.state,
          bodyLength: (issueRes.data.body || '').length,
          labels,
          commentsCount: comments.length,
        },
        `Fetched GitHub Issue #${issueNumber} (${issueRes.data.title || 'untitled'})`
      );

      return {
        title: issueRes.data.title || '',
        body: issueRes.data.body || '',
        labels,
        comments,
      };
    } catch (error) {
      logger.warn(
        { error: (error as Error).message, owner, repo, issueNumber },
        'Failed to fetch GitHub issue details; falling back to command task metadata'
      );
      return null;
    }
  }
}
