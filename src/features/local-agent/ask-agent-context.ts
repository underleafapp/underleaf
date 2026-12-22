import { createContext } from 'react';
import type { LocalAgentRunRequest } from '@underleaf/contracts/agent/local-agent';

export interface AskAgentOptions {
  /** Append and run in the main Agent conversation without opening the sidebar. */
  silent?: boolean;
  /** Optional editor selection captured before submitting. */
  selection?: LocalAgentRunRequest['selection'];
}

export const AskAgentContext = createContext<((prompt?: string, options?: AskAgentOptions) => void) | undefined>(undefined);

/** The open file's session, for quick edits that note themselves in its conversation. */
export const AgentSessionContext = createContext<string | undefined>(undefined);
