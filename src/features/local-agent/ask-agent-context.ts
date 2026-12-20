import { createContext } from 'react';

export const AskAgentContext = createContext<((prompt?: string) => void) | undefined>(undefined);
