import { describe, expect, it } from 'vitest';

import {
  AGENT_POLICY,
  DOCUMENT_POLICY,
  parseAppEnvironment,
} from './policy';

describe('runtime policy contract', () => {
  it('keeps limits named and independent from runtime secrets', () => {
    expect(DOCUMENT_POLICY.maxTitleCharacters).toBe(500);
    expect(AGENT_POLICY.maxAttachmentsPerTurn).toBe(10);
    expect(AGENT_POLICY.maxAttachmentBytes).toBe(8 * 1024 * 1024);
  });

  it('accepts known deployment labels and rejects ambiguous values', () => {
    expect(parseAppEnvironment(undefined)).toBe('development');
    expect(parseAppEnvironment('staging-test')).toBe('staging-test');
    expect(() => parseAppEnvironment('qa')).toThrow('Unsupported APP_ENV');
  });
});
