import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  AGENT_PROTOCOL_VERSION,
  agentEventSchema,
  createAgentEvent,
} from './protocol';

describe('runtime-neutral agent protocol contract', () => {
  it('constructs and validates a versioned heartbeat event', () => {
    const event = createAgentEvent('session-1', 'turn-1', 1, 'heartbeat', {});

    expect(event.protocolVersion).toBe(AGENT_PROTOCOL_VERSION);
    expect(agentEventSchema.safeParse(event).success).toBe(true);
  });

  it('has no imports from runtime-specific layers', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'protocol.ts'), 'utf8');

    expect(source).not.toMatch(/(?:@\/|\.\.\/)+(?:components|routes|hooks|editor|lib|functions|electron)/);
    expect(source).not.toContain('window');
  });
});
