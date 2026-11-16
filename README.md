# SwarmDev — Agent Orchestration Layer (AOL)

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-green.svg)](https://nodejs.org/)
[![Fastify](https://img.shields.io/badge/Fastify-5.2-black.svg)](https://www.fastify.io/)
[![BullMQ](https://img.shields.io/badge/BullMQ-5.41-red.svg)](https://docs.bullmq.io/)
[![Kubernetes](https://img.shields.io/badge/Kubernetes-Jobs-326ce5.svg)](https://kubernetes.io/)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

The **Agent Orchestration Layer (AOL)** is the central autonomous execution engine of **SwarmDev**. It consumes development commands from the Core Backend queue, provisions isolated Kubernetes Job environments, configures AI coding agents, manages execution lifecycles, streams monitoring events, and oversees pull request generation.

---

## 1. System Architecture

```
                 SWARMDEV CORE
                       |
                       |
                Redis / BullMQ
                       |
                       v
              agent.commands.v1
                       |
                       v
                 SWARMDEV AOL
                       |
             +---------+----------+
             |         |          |
             v         v          v
          Command   Lifecycle   Credential
          Manager   Manager     Manager
             |         |          |
             +---------+----------+
                       |
                       v
                 Kubernetes API
                       |
                       v
                 Kubernetes Job (swarmdev-agent-<execution-id>)
                       |
                       v
                AGENT CONTAINER
                       |
             +---------+----------+
             |         |          |
             v         v          v
          GitHub    AI Coding   Monitoring
          API       Agent       Ingestion API
             |         |          |
             +---------+----------+
                       |
                       v
                Pull Request
```

### Key Principles
- **Separation of Concerns:** The AOL is a long-running orchestrator; agent workers run as ephemeral, single-task Kubernetes Jobs.
- **Zero In-Process Agent Execution:** Untrusted user code and agent execution never occur inside the AOL process.
- **Strict Network & Secret Boundaries:** Agent containers never receive Kubernetes API tokens, MongoDB credentials, or unrestricted Redis access.
- **Dual Operating Modes:** Full support for real AI model providers (CLI/API) and zero-cost mock simulation for testing and demonstrations.

---

## 2. Technology Stack

| Layer | Component | Choice |
|---|---|---|
| **Runtime** | Engine | Node.js (v22+ LTS) |
| **Language** | Type Safety | TypeScript (Strict Mode) |
| **HTTP Framework** | API Server | Fastify v5 |
| **Queue Engine** | Message Broker | Redis + BullMQ |
| **Orchestrator** | Workload Isolation | Kubernetes Jobs (`@kubernetes/client-node`) |
| **Validation** | Contract Schemas | Zod |
| **GitHub Integration** | VCS Operations | Octokit |
| **Logging** | Observability | Pino (structured JSON with credential redaction) |
| **Testing** | Test Runner | Vitest |

---

## 3. Repository Structure

```
swarmdev-aol/
├── src/                          # AOL Service Source Code
│   ├── config/                   # Zod-validated environment configuration
│   ├── schemas/                  # Versioned Zod schemas (Commands, Events, Results)
│   ├── interfaces/               # TypeScript interfaces
│   ├── utils/                    # Logger, DNS-1123 sanitizer, exponential backoff, errors
│   ├── modules/
│   │   ├── command-consumer/     # Reliable BullMQ consumer (`agent.commands.v1`)
│   │   ├── orchestration/        # Central execution lifecycle orchestrator
│   │   ├── execution-manager/    # In-memory execution store & admission controller
│   │   ├── lifecycle/            # State machine transition rules
│   │   ├── kubernetes/           # Official K8s client & mock provider
│   │   ├── provisioning/         # Job & Secret specification builder
│   │   ├── credentials/          # Core Backend installation token exchange
│   │   ├── monitoring/           # Monitoring event publisher
│   │   ├── cancellation/         # Graceful SIGTERM cancellation handler
│   │   └── health/               # /health, /health/live, /health/ready probes
│   ├── app.ts                    # Fastify application setup & middleware
│   └── server.ts                 # Service entrypoint & graceful shutdown
│
├── agent/                        # Isolated Agent Worker Workload Container
│   ├── src/
│   │   ├── config/               # Worker environment parser
│   │   ├── git/                  # Git clone, checkout, commit, push operations
│   │   ├── environment/          # Project & dependency detection (Node, Python, Go, Rust)
│   │   ├── coding-agent/         # CodingAgent interface, Mock agent, CLI agent
│   │   ├── github/               # Octokit Pull Request creation
│   │   ├── monitoring/           # Periodic heartbeats & progress events
│   │   ├── execution/            # Worker execution runner
│   │   └── index.ts              # Worker entrypoint
│   ├── Dockerfile                # Agent container multi-stage Dockerfile
│   └── package.json
│
├── k8s/                          # Kubernetes Manifests
│   ├── namespace.yaml            # `swarmdev-agents` namespace with Pod Security restricted
│   ├── service-account.yaml      # Dedicated AOL SA & tokenless Agent SA
│   ├── role.yaml                 # Least-privilege RBAC role for AOL
│   ├── role-binding.yaml         # RoleBinding for AOL controller
│   ├── resource-quota.yaml       # Namespace CPU/Memory/Pod quota
│   ├── network-policy.yaml       # Egress filtering (isolates Mongo, Redis, K8s API)
│   └── aol-deployment.yaml       # Production deployment manifest
│
├── tests/                        # Vitest Unit & Integration Suites
│   ├── unit/                     # Schema, lifecycle, admission, backoff tests
│   └── integration/              # Fastify API, BullMQ consumer, K8s orchestration tests
│
├── Dockerfile                    # AOL Service Dockerfile
├── docker-compose.yml            # Local dev stack (Redis, Mock Monitoring, AOL)
├── .env.example                  # Validated environment configuration template
├── INTEGRATION.md                # Cross-repo contract specifications
└── SECURITY.md                   # Security architecture and threat model
```

---

## 4. Execution Lifecycle

Every execution progresses through deterministic lifecycle states:

```
QUEUED
   │
   ▼
PROVISIONING
   │
   ▼
STARTING
   │
   ▼
RUNNING
   ├──► COMPLETED
   ├──► FAILED
   ├──► CANCELLED
   └──► TIMED_OUT
```

- **Idempotency:** Prevent duplicate Jobs using `commandId`, `agentId`, and deterministic Kubernetes Job names (`swarmdev-agent-<executionId>`).
- **Admission Control:** Rejects or holds workloads when `MAX_CONCURRENT_AGENTS` is exceeded.
- **Timeout Management:** Jobs configure `activeDeadlineSeconds`. When exceeded, AOL terminates the Job, records `TIMED_OUT`, and publishes `AGENT_TIMED_OUT`.
- **Cancellation:** Consumes `CANCEL_AGENT`, sends SIGTERM through Kubernetes termination grace period, cleans up ephemeral secrets, and publishes `AGENT_CANCELLED`.

---

## 5. Quickstart & Local Development

### Prerequisites
- Node.js 22+ & npm 10+
- Docker & Docker Compose
- Optional: Local Kubernetes (`kind`, `k3d`, or `minikube`)

### 1. Clone & Install Dependencies
```bash
git clone https://github.com/swarmdev/swarmdev-aol.git
cd swarmdev-aol

# Install AOL dependencies
npm install

# Install Agent Worker dependencies
cd agent && npm install && cd ..
```

### 2. Configure Environment
```bash
cp .env.example .env
```

### 3. Run Automated Tests
```bash
# Run AOL unit & integration tests
npm test

# Run Agent Worker tests
npm run test:agent

# Run all test suites
npm run test:all
```

### 4. Start Local Development Stack (Docker Compose)
This starts Redis, a Mock Monitoring Ingestion receiver, and the AOL Service:
```bash
docker compose up --build
```

### 5. Verify Health Probes
```bash
# Basic Health
curl -s http://localhost:3002/health | jq

# Liveness
curl -s http://localhost:3002/health/live | jq

# Readiness
curl -s http://localhost:3002/health/ready | jq
```

---

## 6. Submitting a Task (Queue Command)

To submit an execution command to BullMQ:

```typescript
import { Queue } from 'bullmq';

const queue = new Queue('agent.commands.v1', {
  connection: { host: 'localhost', port: 6379 },
  prefix: 'swarmdev',
});

await queue.add('CREATE_AGENT', {
  schemaVersion: 1,
  commandId: 'cmd_1001',
  correlationId: 'corr_1001',
  commandType: 'CREATE_AGENT',
  agentId: 'agent_1001',
  executionId: 'exec_1001',
  projectId: 'proj_1001',
  requestedBy: 'user_42',
  repository: {
    repositoryId: 'repo_99',
    owner: 'example-org',
    name: 'demo-repo',
    fullName: 'example-org/demo-repo',
    defaultBranch: 'main',
    installationId: 12345,
  },
  task: {
    type: 'GITHUB_ISSUE',
    issueNumber: 42,
    description: 'Fix authentication session timeout and add regression tests',
  },
  git: {
    baseBranch: 'main',
    targetBranch: 'swarmdev/agent-1001',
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
});
```

---

## 7. Kubernetes Deployment

To deploy AOL into a cluster (kind, k3s, or managed EKS/GKE):

```bash
# 1. Apply namespace, service accounts, and RBAC
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/service-account.yaml
kubectl apply -f k8s/role.yaml
kubectl apply -f k8s/role-binding.yaml
kubectl apply -f k8s/resource-quota.yaml
kubectl apply -f k8s/network-policy.yaml

# 2. Deploy AOL Controller
kubectl apply -f k8s/aol-deployment.yaml
```

---

## 8. Troubleshooting

| Issue | Cause | Solution |
|---|---|---|
| `CoreV1Api client not available` | `KUBERNETES_CONFIG_MODE` set to `kubeconfig` without cluster | Set `KUBERNETES_CONFIG_MODE=mock` in `.env` |
| `Admission throttled by concurrency limit` | Active executions count $\ge$ `MAX_CONCURRENT_AGENTS` | Increase `MAX_CONCURRENT_AGENTS` or wait for job completion |
| `Redis connection error` | Redis not reachable at `REDIS_HOST:REDIS_PORT` | Start Redis via `docker compose up redis -d` |
| `Illegal lifecycle transition attempted` | Invalid sequence (e.g. skipping `STARTING`) | Ensure state machine rules in `LifecycleService` are adhered to |
