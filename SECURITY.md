# SwarmDev — Security Architecture & Threat Model

This document outlines the security boundaries, credential lifecycles, and isolation mechanisms enforced by the **Agent Orchestration Layer (AOL)** and **Agent Worker** workloads.

---

## 1. Security Architecture Principles

```
+--------------------------------------------------------------------------------+
|                               HOST INFRASTRUCTURE                              |
|                                                                                |
|  +-------------------------+                     +--------------------------+  |
|  |     SWARMDEV AOL        |                     |   KUBERNETES CONTROL     |  |
|  |     (Controller)        |                     |         PLANE            |  |
|  |                         |  Submit Jobs        |                          |  |
|  |  * Scoped K8s Role      |-------------------->|  * Role / RoleBinding    |  |
|  |  * Ephemeral Secrets    |                     |  * Namespace Quotas      |  |
|  |  * BullMQ Worker        |                     +--------------------------+  |
|  +-------------------------+                                   |               |
|               |                                                | Launches      |
|               | Injects Scoped Secret                          v               |
|               +--------------------------------->+--------------------------+  |
|                                                  |    AGENT WORKER POD      |  |
|                                                  |   (Untrusted Sandbox)    |  |
|                                                  |                          |  |
|                                                  | * UID 10001 (Non-root)   |  |
|                                                  | * Drop ALL capabilities  |  |
|                                                  | * No K8s token mounted   |  |
|                                                  | * NetworkPolicy egress   |  |
|                                                  | * Ephemeral volume       |  |
|                                                  +--------------------------+  |
|                                                                |               |
|                                           Allowed Outbound:    | Blocked:      |
|                                           * Monitoring (3003)  | * Mongo 27017 |
|                                           * GitHub (443)       | * Redis 6379  |
|                                           * Registries (443)   | * K8s API 6443|
+--------------------------------------------------------------------------------+
```

---

## 2. Workload & Container Hardening

Every Agent Worker executes within a strictly sandboxed container:

1. **Non-Root Execution:** Containers run under unprivileged user `agent` (`UID 10001`, `GID 10001`). `runAsNonRoot: true` is strictly enforced.
2. **Capability Dropping:** All Linux kernel capabilities are explicitly dropped (`capabilities: drop: ["ALL"]`). Privilege escalation is disabled (`allowPrivilegeEscalation: false`).
3. **Seccomp Profiling:** Enabled with `RuntimeDefault` profile to block unauthorized syscalls.
4. **No ServiceAccount Tokens:** `automountServiceAccountToken: false` is configured for agent pods. The agent container cannot authenticate to or discover the Kubernetes API server.
5. **Host Isolation:** `hostNetwork: false`, `hostPID: false`, and `hostIPC: false` are enforced. No `hostPath` volume mounts are permitted.

---

## 3. Credential & Secret Management

### A. GitHub Installation Access Tokens
- **Short-Lived:** Tokens are minted on-demand via `swarmdev-core` with 1-hour expiration.
- **Repository-Scoped:** Access is restricted to the specific target repository.
- **Ephemeral Delivery:** Delivered via an ephemeral Kubernetes Secret (`swarmdev-secret-<executionId>`) mounted into the container.
- **Immediate Destruction:** Secrets are deleted immediately upon job completion, failure, cancellation, or timeout.
- **Never Logged:** Output logs are sanitized using Pino regex redaction masks (`ghs_*`, `token`, `password`, `secret`).

### B. AI Model Credentials
- Model API keys are never baked into container images or committed to version control.
- Credentials are referenced via Kubernetes Secrets or injected at runtime only for authorized providers.

---

## 4. Network Security Boundaries

Kubernetes `NetworkPolicy` (`k8s/network-policy.yaml`) isolates the agent namespace:

| Destination | Port | Status | Justification |
|---|---|---|---|
| **Kube-DNS** | 53 (UDP/TCP) | **ALLOWED** | Required for external domain name resolution |
| **SwarmDev Monitoring** | 3003 (TCP) | **ALLOWED** | Authenticated event and progress ingestion |
| **GitHub API / Git HTTPS** | 443 (TCP) | **ALLOWED** | Repository cloning, pushes, and PR creation |
| **Public Registries** | 443 (TCP) | **ALLOWED** | Dependency installation (npm, PyPI) |
| **Kubernetes API Server** | 443 / 6443 | **BLOCKED** | Agent has zero access to cluster control plane |
| **MongoDB Database** | 27017 (TCP) | **BLOCKED** | Agent never connects directly to database |
| **Redis Broker** | 6379 (TCP) | **BLOCKED** | Agent cannot read or tamper with command queues |

---

## 5. Threat Model & Mitigations

| Threat | Impact | Implemented Mitigation |
|---|---|---|
| **Malicious Code Execution** | Untrusted repo executes malware | Unprivileged container, dropped capabilities, no host mounts, restricted network policy |
| **Cluster Escape** | Attacker attempts to compromise k8s node | Non-root UID, `allowPrivilegeEscalation: false`, dropped capabilities, seccomp default |
| **Credential Exfiltration** | Attacker attempts to steal GitHub token | Short-lived token scoped only to that single repo; deleted on finish; outbound network restricted |
| **Resource Exhaustion / DoS** | Cryptomining or infinite loops | `activeDeadlineSeconds` enforces timeout; `ResourceQuota` enforces namespace CPU/memory limits |
| **Database Tampering** | Attacker accesses internal MongoDB | NetworkPolicy blocks CIDRs for internal DBs; agents receive zero database credentials |
| **Queue Injection** | Unauthorized tasks placed on queue | Queue is inaccessible from agent network; AOL validates versioned Zod schemas |
