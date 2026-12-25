import { describe, expect, it } from 'vitest';

import {
  AGENT_POLICY,
  DOCUMENT_POLICY,
} from './policy';

describe('runtime policy contract', () => {
  it('keeps limits named and independent from runtime secrets', () => {
    expect(DOCUMENT_POLICY.maxTitleCharacters).toBe(500);
    expect(AGENT_POLICY.maxAttachmentsPerTurn).toBe(10);
    expect(AGENT_POLICY.maxAttachmentBytes).toBe(8 * 1024 * 1024);
  });
});
