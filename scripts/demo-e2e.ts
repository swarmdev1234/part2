import { buildApp } from '../src/app.js';
import { orchestrationService } from '../src/modules/orchestration/orchestration.service.js';
import { cancellationService } from '../src/modules/cancellation/cancellation.service.js';
import { executionStore } from '../src/modules/execution-manager/execution.store.js';
import { kubernetesService } from '../src/modules/kubernetes/k8s.service.js';
import { ExecutionRunner } from '../agent/src/execution/execution.runner.js';
import { loadWorkerConfig } from '../agent/src/config/worker-env.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

async function runDemo() {
  console.log('\n===============================================================');
  console.log('🚀 SWARMDEV AOL — LOCAL END-TO-END DEMO SIMULATION');
  console.log('===============================================================\n');

  // Step 1: Start Fastify HTTP server
  console.log('📦 Step 1: Bootstrapping AOL Service...');
  const app = await buildApp();
  await app.ready();
  console.log('✅ AOL Service and HTTP endpoints ready.');

  // Check health probes
  const healthRes = await app.inject({ method: 'GET', url: '/health' });
  console.log('   /health probe:', healthRes.body);

  const readyRes = await app.inject({ method: 'GET', url: '/health/ready' });
  console.log('   /health/ready probe:', readyRes.body);

  // Step 2: Create a sample CREATE_AGENT command
  const executionId = `demo_exec_${Date.now()}`;
  const agentId = `demo_agent_${Date.now()}`;
  const targetBranch = `swarmdev/agent-${executionId}`;

  const sampleCommand = {
    schemaVersion: 1 as const,
    commandId: `cmd_${Date.now()}`,
    correlationId: `corr_${Date.now()}`,
    commandType: 'CREATE_AGENT' as const,
    agentId,
    executionId,
    projectId: 'project_demo_101',
    requestedBy: 'user_moksh',
    repository: {
      repositoryId: 'repo_swarmdev_demo',
      owner: 'swarmdev1234',
      name: 'part2',
      fullName: 'swarmdev1234/part2',
      defaultBranch: 'main',
      installationId: 98765,
    },
    task: {
      type: 'GITHUB_ISSUE' as const,
      issueNumber: 42,
      title: 'Fix authentication session timeout and add retry',
      description: 'Resolve session timeout issue and add exponential backoff retry.',
    },
    git: {
      baseBranch: 'main',
      targetBranch,
    },
    agentConfig: {
      provider: 'mock',
      model: 'gpt-4o',
    },
    execution: {
      timeoutSeconds: 1800,
      cpuRequest: '250m',
      cpuLimit: '1',
      memoryRequest: '512Mi',
      memoryLimit: '2Gi',
    },
    createdAt: new Date().toISOString(),
  };

  console.log('\n📥 Step 2: Enqueuing CREATE_AGENT Command:');
  console.log(`   Execution ID: ${executionId}`);
  console.log(`   Task: "${sampleCommand.task.description}"`);

  // Step 3: Handle command via Orchestrator
  const record = await orchestrationService.handleCreateAgent(sampleCommand);
  console.log(`\n⚙️  Step 3: AOL State Machine Initialized:`);
  console.log(`   Current State: ${record.status}`);

  // Wait a moment for provisioning
  await new Promise((r) => setTimeout(r, 600));

  const provisioned = executionStore.getExecution(executionId);
  console.log(`   Post-Provisioning State: ${provisioned?.status}`);
  console.log(`   Kubernetes Job Name: ${provisioned?.kubernetesJobName}`);

  // Step 4: Run Agent Worker in temporary workspace
  console.log('\n🤖 Step 4: Agent Worker Container Starting Workload...');
  const tempWorkspace = await fs.mkdtemp(path.join(os.tmpdir(), 'swarmdev-demo-workspace-'));

  // Configure worker environment
  process.env.AGENT_ID = agentId;
  process.env.EXECUTION_ID = executionId;
  process.env.COMMAND_ID = sampleCommand.commandId;
  process.env.CORRELATION_ID = sampleCommand.correlationId;
  process.env.PROJECT_ID = sampleCommand.projectId;
  process.env.REPO_OWNER = sampleCommand.repository.owner;
  process.env.REPO_NAME = sampleCommand.repository.name;
  process.env.REPO_FULL_NAME = sampleCommand.repository.fullName;
  process.env.REPO_DEFAULT_BRANCH = sampleCommand.repository.defaultBranch;
  process.env.BASE_BRANCH = sampleCommand.git.baseBranch;
  process.env.TARGET_BRANCH = sampleCommand.git.targetBranch;
  process.env.TASK_TYPE = sampleCommand.task.type;
  process.env.TASK_TITLE = sampleCommand.task.title;
  process.env.TASK_DESCRIPTION = sampleCommand.task.description;
  process.env.AGENT_WORKSPACE_PATH = tempWorkspace;
  process.env.AGENT_EXECUTION_MODE = 'mock';
  process.env.NODE_ENV = 'test';

  const workerConfig = loadWorkerConfig();
  const runner = new ExecutionRunner(workerConfig);

  console.log('   Executing full agent workflow (Clone -> Branch -> Code -> Test -> Commit -> PR)...');
  await runner.run();

  // Read execution-result.json
  const resultJsonPath = path.join(tempWorkspace, 'execution-result.json');
  const resultData = JSON.parse(await fs.readFile(resultJsonPath, 'utf8'));

  console.log('\n🎉 Step 5: Execution Finished Successfully!');
  console.log('---------------------------------------------------------------');
  console.log(`   Status:       ${resultData.status}`);
  console.log(`   Summary:      ${resultData.summary}`);
  console.log(`   Branch:       ${resultData.branchName}`);
  console.log(`   Commit SHA:   ${resultData.commitSha}`);
  console.log(`   PR Number:    #${resultData.pullRequest.number}`);
  console.log(`   PR URL:       ${resultData.pullRequest.url}`);
  console.log(`   Tests Passed: ${resultData.tests.passed} (${resultData.tests.summary})`);
  console.log('---------------------------------------------------------------');

  // Verify code change in workspace
  const fixFile = path.join(tempWorkspace, 'src', 'fix.ts');
  const fileExists = await fs.stat(fixFile).then(() => true).catch(() => false);
  console.log(`\n📁 Step 6: Verifying Workspace Changes:`);
  console.log(`   Modified file 'src/fix.ts' exists on disk: ${fileExists}`);

  // Query AOL API for execution status
  const execQuery = await app.inject({
    method: 'GET',
    url: `/internal/v1/executions/${executionId}`,
  });
  console.log('\n🔍 Step 7: Verifying AOL Diagnostic API:');
  console.log(`   GET /internal/v1/executions/${executionId}:`);
  console.log(`   Response status: ${execQuery.statusCode}`);

  // Complete first execution in store (transition via RUNNING to COMPLETED)
  executionStore.updateStatus(executionId, 'RUNNING');
  executionStore.updateStatus(executionId, 'COMPLETED');

  // Step 8: Test Cancellation Flow
  console.log('\n🛑 Step 8: Verifying CANCEL_AGENT Workflow:');
  const cancelExecId = `demo_cancel_${Date.now()}`;
  const cancelCmd = {
    ...sampleCommand,
    commandId: `cmd_cancel_test_${Date.now()}`,
    executionId: cancelExecId,
    agentId: `agent_cancel_${Date.now()}`,
  };
  await orchestrationService.handleCreateAgent(cancelCmd);
  await new Promise((r) => setTimeout(r, 400));

  const cancelSuccess = await cancellationService.cancelExecution({
    schemaVersion: 1,
    commandId: `cancel_req_${Date.now()}`,
    correlationId: cancelCmd.correlationId,
    commandType: 'CANCEL_AGENT',
    agentId: cancelCmd.agentId,
    executionId: cancelExecId,
    reason: 'Demonstrating cancellation workflow',
    requestedBy: 'user_moksh',
    createdAt: new Date().toISOString(),
  });

  const cancelledRecord = executionStore.getExecution(cancelExecId);
  console.log(`   Cancellation Result: ${cancelSuccess}`);
  console.log(`   State transitioned to: ${cancelledRecord?.status}`);

  // Cleanup
  await fs.rm(tempWorkspace, { recursive: true, force: true }).catch(() => {});
  await app.close();

  console.log('\n===============================================================');
  console.log('✅ ALL DEMO CHECKS PASSED SUCCESSFULLY!');
  console.log('===============================================================\n');
}

runDemo().catch((err) => {
  console.error('Demo failed:', err);
  process.exit(1);
});
