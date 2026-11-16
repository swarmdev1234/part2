# SwarmDev — Integration Contracts & Cross-Repository Specifications

This document defines the formal, versioned interface contracts between **`swarmdev-aol`** and the other three SwarmDev repositories:
- `swarmdev-core` (Core Backend)
- `swarmdev-monitoring` (Monitoring Service)
- `swarmdev-app` (BFF and Frontend)

---

## 1. Core Backend Integration (`swarmdev-core`)

### 1.1 Command Queue: `agent.commands.v1`
The AOL consumes commands exclusively from the Redis BullMQ queue named `agent.commands.v1`.

#### A. `CREATE_AGENT` Command Schema (v1)
```json
{
  "schemaVersion": 1,
  "commandId": "cmd_123",
  "correlationId": "corr_123",
  "commandType": "CREATE_AGENT",
  "agentId": "agent_123",
  "executionId": "exec_123",
  "projectId": "project_123",
  "requestedBy": "user_123",
  "repository": {
    "repositoryId": "repo_123",
    "owner": "example",
    "name": "example-repository",
    "fullName": "example/example-repository",
    "defaultBranch": "main",
    "installationId": 12345
  },
  "task": {
    "type": "GITHUB_ISSUE",
    "issueNumber": 42,
    "title": "Fix auth session timeout",
    "description": "Investigate and resolve session timeout bug in API."
  },
  "git": {
    "baseBranch": "main",
    "targetBranch": "swarmdev/agent-123"
  },
  "agentConfig": {
    "provider": "mock",
    "model": "gpt-4o"
  },
  "execution": {
    "timeoutSeconds": 1800,
    "cpuRequest": "250m",
    "cpuLimit": "1",
    "memoryRequest": "512Mi",
    "memoryLimit": "2Gi"
  },
  "createdAt": "2026-11-17T00:00:00.000Z"
}
```

#### B. `CANCEL_AGENT` Command Schema (v1)
```json
{
  "schemaVersion": 1,
  "commandId": "cmd_cancel_456",
  "correlationId": "corr_123",
  "commandType": "CANCEL_AGENT",
  "agentId": "agent_123",
  "executionId": "exec_123",
  "reason": "Cancelled by user request",
  "requestedBy": "user_123",
  "createdAt": "2026-11-17T00:05:00.000Z"
}
```

---

### 1.2 GitHub Scoped Installation Token API
When preparing an execution environment, AOL requests a short-lived repository installation token from `swarmdev-core`.

- **Endpoint:** `POST /internal/v1/github/installation-token`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer <CORE_SERVICE_AUTH_SECRET>`

**Request Payload:**
```json
{
  "installationId": 12345,
  "repositoryId": "repo_123",
  "executionId": "exec_123"
}
```

**Response Payload (200 OK):**
```json
{
  "token": "ghs_16charOctokitTokenExample",
  "expiresAt": "2026-11-17T01:00:00.000Z",
  "permissions": {
    "contents": "write",
    "pull_requests": "write",
    "issues": "read"
  },
  "repository": "example/example-repository"
}
```

---

## 2. Monitoring Service Integration (`swarmdev-monitoring`)

### 2.1 Event Ingestion API
Both the AOL and the containerized Agent Worker stream structured lifecycle and progress events to `swarmdev-monitoring`.

- **Primary Endpoint:** `POST /internal/v1/events`
- **Fallback Endpoint:** `POST /internal/v1/agents/events`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer <MONITORING_SERVICE_AUTH_SECRET>`

### 2.2 Event Contract (v1)
```json
{
  "schemaVersion": 1,
  "eventId": "evt_1794857417395_c9y4r05",
  "eventType": "AGENT_STARTED",
  "agentId": "agent_123",
  "executionId": "exec_123",
  "correlationId": "corr_123",
  "projectId": "project_123",
  "taskId": "task_123",
  "repositoryId": "example-repository",
  "installationId": 12345,
  "source": "aol",
  "severity": "info",
  "message": "Agent Worker container is active and running",
  "timestamp": "2026-11-17T00:01:00.000Z",
  "payload": {
    "podName": "swarmdev-agent-exec-123-pod"
  }
}
```

### 2.3 Supported Event Types

| Category | Event Type | Emitter | Description |
|---|---|---|---|
| **Lifecycle** | `AGENT_CREATED` | AOL | Execution command accepted and stored |
| | `AGENT_QUEUED` | AOL | Execution placed in queue for admission |
| | `AGENT_PROVISIONING` | AOL | Token requested, Secret and K8s Job created |
| | `AGENT_STARTING` | AOL | Kubernetes Job submitted |
| | `AGENT_STARTED` | AOL / Worker | Pod container entered Running phase |
| | `AGENT_COMPLETED` | AOL / Worker | Task executed, PR created, container exited with 0 |
| | `AGENT_FAILED` | AOL / Worker | Execution failed |
| | `AGENT_CANCELLED` | AOL | User requested cancellation |
| | `AGENT_TIMED_OUT` | AOL | Execution exceeded timeoutSeconds |
| **Progress** | `AGENT_PROGRESS` | Worker | Stage changes (Analyzing, Coding, Testing) |
| | `AGENT_MESSAGE` | Worker | Human-readable narrative update |
| | `AGENT_HEARTBEAT` | Worker | Periodic ping with memory and uptime |
| | `TESTS_STARTED` | Worker | Automated test suite execution initiated |
| | `TESTS_COMPLETED` | Worker | Test suite results summary |
| **Git & PR** | `REPOSITORY_CLONED` | Worker | Git clone completed |
| | `BRANCH_CREATED` | Worker | Target branch checked out |
| | `DEPENDENCIES_INSTALLED`| Worker | Package installation completed |
| | `CODE_CHANGES_COMMITTED`| Worker | Git commit created |
| | `PULL_REQUEST_CREATED`| Worker | GitHub PR submitted via Octokit |
| **Infra** | `CREDENTIAL_RETRIEVAL_FAILED` | AOL | Core backend token exchange failed |
| | `JOB_CREATION_FAILED` | AOL | Kubernetes API rejected Job submission |
| | `EXECUTION_TIMEOUT` | AOL | Active deadline exceeded |

---

## 3. Frontend & BFF Integration (`swarmdev-app`)

The Frontend and BFF never communicate with agent containers directly. All status and logs are queried via `swarmdev-monitoring` or internal diagnostic endpoints on `swarmdev-aol`:

### Internal Diagnostic Endpoints
- `GET /health` — Service status and active execution count.
- `GET /health/live` — Liveness probe.
- `GET /health/ready` — Readiness probe (checks Redis and Kubernetes readiness).
- `GET /internal/v1/executions` — List executions (filters: `status`, `agentId`, `projectId`).
- `GET /internal/v1/executions/:executionId` — Retrieve execution details.
- `POST /internal/v1/executions/:executionId/cancel` — Trigger cancellation.
- `GET /internal/v1/executions/:executionId/logs` — Read pod container logs.

---

## 4. Structured Execution Result

When execution finishes, the worker publishes the final result to `execution-result.json` and emits `AGENT_COMPLETED`:

```json
{
  "agentId": "agent_123",
  "executionId": "exec_123",
  "status": "COMPLETED",
  "summary": "Fixed database connection timeout bug. Implemented backoff retry.",
  "branchName": "swarmdev/agent-123",
  "commitSha": "9f83ac42e01b",
  "pullRequest": {
    "number": 42,
    "url": "https://github.com/example/example-repository/pull/42"
  },
  "tests": {
    "executed": true,
    "passed": true,
    "summary": "All 18 unit tests passed"
  },
  "startedAt": "2026-11-17T00:00:30.000Z",
  "completedAt": "2026-11-17T00:03:15.000Z"
}
```
