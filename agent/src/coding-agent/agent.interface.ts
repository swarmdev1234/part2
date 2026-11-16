export interface AgentInput {
  agentId: string;
  executionId: string;
  workspaceDir: string;
  taskType: string;
  issueNumber?: number;
  taskTitle?: string;
  taskDescription: string;
  baseBranch: string;
  targetBranch: string;
  onProgress?: (message: string) => Promise<void>;
}

export interface AgentResult {
  status: 'COMPLETED' | 'FAILED' | 'CANCELLED';
  summary: string;
  testsExecuted: boolean;
  testsPassed: boolean;
  testsSummary: string;
  modifiedFiles: string[];
  error?: string;
}

export type AgentStatus = 'IDLE' | 'ANALYZING' | 'CODING' | 'TESTING' | 'COMPLETED' | 'FAILED';

export interface AgentConfiguration {
  provider: string;
  model: string;
  command?: string;
  timeoutSeconds: number;
  apiKey?: string;
}

export interface AgentMessage {
  timestamp: string;
  stage: string;
  message: string;
}

export interface CodingAgent {
  execute(input: AgentInput): Promise<AgentResult>;
  cancel(agentId: string): Promise<void>;
  getStatus(agentId: string): Promise<AgentStatus>;
}
