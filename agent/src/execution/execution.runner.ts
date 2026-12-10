import fs from 'node:fs/promises';
import path from 'node:path';
import type { WorkerEnv } from '../config/worker-env.js';
import { AgentMonitoringClient } from '../monitoring/agent-monitoring.client.js';
import { HeartbeatService } from '../monitoring/heartbeat.service.js';
import { GitService } from '../git/git.service.js';
import { EnvironmentManager } from '../environment/environment.manager.js';
import { AgentFactory } from '../coding-agent/agent.factory.js';
import { IssueService } from '../github/issue.service.js';
import { PullRequestService, PullRequestOutcome } from '../github/pr.service.js';
import { logger } from '../utils/logger.js';

export class ExecutionRunner {
  private config: WorkerEnv;
  private monitoring: AgentMonitoringClient;
  private heartbeat: HeartbeatService;
  private git: GitService;
  private envManager: EnvironmentManager;

  constructor(config: WorkerEnv) {
    this.config = config;
    this.monitoring = new AgentMonitoringClient(config);
    this.heartbeat = new HeartbeatService(this.monitoring, config.HEARTBEAT_INTERVAL_MS);

    this.git = new GitService({
      workspaceDir: config.AGENT_WORKSPACE_PATH,
      token: config.GITHUB_INSTALLATION_TOKEN,
      repoFullName: config.REPO_FULL_NAME,
      baseBranch: config.BASE_BRANCH,
      targetBranch: config.TARGET_BRANCH,
      isMockMode: config.AGENT_EXECUTION_MODE === 'mock',
    });

    this.envManager = new EnvironmentManager(config.AGENT_WORKSPACE_PATH);
  }

  public async run(): Promise<void> {
    const startTime = new Date().toISOString();
    const runStartMs = Date.now();
    const log = logger.child({
      agentId: this.config.AGENT_ID,
      executionId: this.config.EXECUTION_ID,
      correlationId: this.config.CORRELATION_ID,
      repo: this.config.REPO_FULL_NAME,
      issueNumber: this.config.TASK_ISSUE_NUMBER || undefined,
    });

    log.info(
      {
        executionMode: this.config.AGENT_EXECUTION_MODE,
        provider: this.config.CODING_AGENT_PROVIDER,
        model: this.config.CODING_AGENT_MODEL,
        baseBranch: this.config.BASE_BRANCH,
        targetBranch: this.config.TARGET_BRANCH,
        workspaceDir: this.config.AGENT_WORKSPACE_PATH,
      },
      'Agent Worker starting execution workflow'
    );

    // 1. Start heartbeat service
    this.heartbeat.start();

    try {
      // 2. Notify container started
      await this.monitoring.sendEvent('CONTAINER_STARTED', 'Agent Worker container initialized');

      // 3. Clone Repository
      await this.monitoring.sendMessage(`Cloning repository ${this.config.REPO_FULL_NAME}`);
      await this.git.cloneRepository();
      await this.monitoring.sendEvent('REPOSITORY_CLONED', `Cloned repository ${this.config.REPO_FULL_NAME}`);

      // 4. Branch setup
      await this.monitoring.sendMessage(`Creating branch ${this.config.TARGET_BRANCH}`);
      await this.git.setupBranch();
      await this.monitoring.sendEvent(
        'BRANCH_CREATED',
        `Created branch ${this.config.TARGET_BRANCH} from ${this.config.BASE_BRANCH}`
      );

      // 5. Environment & Dependencies
      await this.monitoring.sendMessage('Detecting repository type and installing dependencies');
      await this.envManager.setupDependencies();
      await this.monitoring.sendEvent('DEPENDENCIES_INSTALLED', 'Repository environment ready');

      // 6. Coding Agent Initialization
      const agent = AgentFactory.createAgent(
        {
          provider: this.config.CODING_AGENT_PROVIDER,
          model: this.config.CODING_AGENT_MODEL,
          command: this.config.CODING_AGENT_COMMAND,
          timeoutSeconds: this.config.CODING_AGENT_TIMEOUT,
          apiKey: this.config.MODEL_API_KEY,
        },
        this.config.AGENT_EXECUTION_MODE
      );

      await this.monitoring.sendEvent(
        'AGENT_STARTED',
        `Coding Agent active (${this.config.CODING_AGENT_PROVIDER} - ${this.config.CODING_AGENT_MODEL})`
      );

      // 7. Execute Coding Task
      const parsedIssueNum = this.config.TASK_ISSUE_NUMBER
        ? parseInt(this.config.TASK_ISSUE_NUMBER, 10)
        : undefined;
      const issueNum =
        parsedIssueNum !== undefined && !isNaN(parsedIssueNum) ? parsedIssueNum : undefined;

      let taskTitle = this.config.TASK_TITLE || '';
      let taskDescription = this.config.TASK_DESCRIPTION;

      if (
        this.config.AGENT_EXECUTION_MODE === 'real' &&
        this.config.TASK_TYPE === 'GITHUB_ISSUE' &&
        issueNum &&
        this.config.GITHUB_INSTALLATION_TOKEN
      ) {
        await this.monitoring.sendMessage(`Fetching GitHub Issue #${issueNum} details`);
        const issueContext = await IssueService.fetchIssueContext(
          this.config.GITHUB_INSTALLATION_TOKEN,
          this.config.REPO_OWNER,
          this.config.REPO_NAME,
          issueNum
        );
        if (issueContext) {
          taskTitle = issueContext.title || taskTitle;
          const sections = [
            `GitHub Issue #${issueNum}: ${issueContext.title}`,
            issueContext.labels.length > 0 ? `Labels: ${issueContext.labels.join(', ')}` : '',
            issueContext.body ? `Issue Description:\n${issueContext.body}` : 'Issue Description: (empty)',
            issueContext.comments.length > 0
              ? `Issue Comments:\n${issueContext.comments.join('\n---\n')}`
              : '',
            this.config.TASK_DESCRIPTION ? `Command Note: ${this.config.TASK_DESCRIPTION}` : '',
          ].filter(Boolean);
          taskDescription = sections.join('\n\n');
        }
      }

      log.info(
        {
          taskType: this.config.TASK_TYPE,
          issueNumber: issueNum,
          taskTitle,
          taskDescriptionPreview: taskDescription.slice(0, 200),
        },
        'Handing off task to coding agent'
      );

      const agentResult = await agent.execute({
        agentId: this.config.AGENT_ID,
        executionId: this.config.EXECUTION_ID,
        workspaceDir: this.config.AGENT_WORKSPACE_PATH,
        taskType: this.config.TASK_TYPE,
        issueNumber: issueNum,
        taskTitle,
        taskDescription,
        baseBranch: this.config.BASE_BRANCH,
        targetBranch: this.config.TARGET_BRANCH,
        onProgress: async (msg) => {
          await this.monitoring.sendMessage(msg);
        },
      });

      log.info(
        {
          status: agentResult.status,
          modifiedFiles: agentResult.modifiedFiles,
          testsExecuted: agentResult.testsExecuted,
          testsPassed: agentResult.testsPassed,
          testsSummary: agentResult.testsSummary,
          summary: agentResult.summary,
        },
        `Coding agent finished with status ${agentResult.status}`
      );

      if (agentResult.status !== 'COMPLETED') {
        throw new Error(`Coding agent ended with status ${agentResult.status}: ${agentResult.summary}`);
      }

      // 8. Commit Changes
      await this.monitoring.sendMessage('Committing code modifications');
      const commitMessage = `feat: ${taskTitle || taskDescription.slice(0, 50)}\n\nResolves: ${taskDescription}`;
      const commitSha = await this.git.commitChanges(commitMessage);
      await this.monitoring.sendEvent('CODE_CHANGES_COMMITTED', `Committed changes with SHA ${commitSha}`, {
        commitSha,
        modifiedFiles: agentResult.modifiedFiles,
      });

      // 9. Push Branch
      await this.monitoring.sendMessage(`Pushing branch ${this.config.TARGET_BRANCH} to origin`);
      await this.git.pushBranch();

      // 10. Pull Request Creation
      await this.monitoring.sendMessage('Creating GitHub Pull Request');
      const pr: PullRequestOutcome = await PullRequestService.createPullRequest({
        token: this.config.GITHUB_INSTALLATION_TOKEN,
        owner: this.config.REPO_OWNER,
        repo: this.config.REPO_NAME,
        baseBranch: this.config.BASE_BRANCH,
        targetBranch: this.config.TARGET_BRANCH,
        taskTitle,
        taskDescription,
        issueNumber: issueNum,
        commitSha,
        testsSummary: agentResult.testsSummary,
        agentSummary: agentResult.summary,
        isMockMode: this.config.AGENT_EXECUTION_MODE === 'mock',
      });

      await this.monitoring.sendEvent(
        'PULL_REQUEST_CREATED',
        `Created Pull Request #${pr.number}: ${pr.url}`,
        {
          pullRequestNumber: pr.number,
          pullRequestUrl: pr.url,
          targetBranch: pr.targetBranch,
          commitSha,
        }
      );

      // 11. Final Result
      const completedAt = new Date().toISOString();
      const finalResult = {
        agentId: this.config.AGENT_ID,
        executionId: this.config.EXECUTION_ID,
        status: 'COMPLETED',
        summary: agentResult.summary,
        branchName: this.config.TARGET_BRANCH,
        commitSha,
        pullRequest: {
          number: pr.number,
          url: pr.url,
        },
        tests: {
          executed: agentResult.testsExecuted,
          passed: agentResult.testsPassed,
          summary: agentResult.testsSummary,
        },
        startedAt: startTime,
        completedAt,
      };

      // Write result to file for AOL collection
      const resultFilePath = path.join(this.config.AGENT_WORKSPACE_PATH, 'execution-result.json');
      await fs.writeFile(resultFilePath, JSON.stringify(finalResult, null, 2));

      await this.monitoring.sendEvent(
        'AGENT_COMPLETED',
        'Agent task execution completed successfully',
        finalResult
      );

      log.info(
        {
          prNumber: pr.number,
          prUrl: pr.url,
          commitSha,
          modifiedFiles: agentResult.modifiedFiles,
          resultFilePath,
          durationMs: Date.now() - runStartMs,
        },
        'Agent Worker execution workflow finished successfully'
      );
    } catch (error) {
      log.error(
        { error: (error as Error).message, durationMs: Date.now() - runStartMs },
        'Agent Worker encountered fatal execution failure'
      );

      await this.monitoring.sendEvent(
        'AGENT_FAILED',
        `Agent execution failed: ${(error as Error).message}`,
        { error: (error as Error).message },
        'error'
      );

      throw error;
    } finally {
      this.heartbeat.stop();
    }
  }
}
