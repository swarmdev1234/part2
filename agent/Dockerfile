# ==============================================================================
# SwarmDev Agent Worker - Isolated Containerized Workload Dockerfile
# ==============================================================================

# ------------------------------------------------------------------------------
# Stage 1: Build
# ------------------------------------------------------------------------------
FROM node:22-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src/ ./src/

RUN npm run build && npm prune --production

# ------------------------------------------------------------------------------
# Stage 2: Runtime
# ------------------------------------------------------------------------------
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV AGENT_WORKSPACE_PATH=/workspace

# Install runtime utilities: git, bash, dumb-init, python3
RUN apk add --no-cache \
    git \
    bash \
    dumb-init \
    python3 \
    py3-pip \
    ca-certificates

# Create non-root user (UID 10001) and dedicated workspace
RUN addgroup -g 10001 agent && \
    adduser -u 10001 -G agent -s /bin/bash -D agent && \
    mkdir -p /workspace /tmp && \
    chown -R agent:agent /workspace /tmp

USER agent

# Copy compiled worker code and production dependencies
COPY --chown=agent:agent --from=builder /app/package.json ./
COPY --chown=agent:agent --from=builder /app/node_modules ./node_modules
COPY --chown=agent:agent --from=builder /app/dist ./dist

WORKDIR /workspace

ENTRYPOINT ["/usr/bin/dumb-init", "--"]
CMD ["node", "/app/dist/index.js"]
