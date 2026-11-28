import { describe, expect, it } from 'vitest';

import {
  AgentDomainError,
  DocumentDomainError,
  ExportDomainError,
  UploadDomainError,
  isDomainError,
} from './errors';

describe('domain error contract', () => {
  it('keeps codes and retry policy independent from transport adapters', () => {
    const error = new AgentDomainError('MODEL_TIMEOUT', 'Timed out', {
      retryable: true,
      status: 504,
    });

    expect(error).toMatchObject({
      code: 'MODEL_TIMEOUT',
      retryable: true,
      status: 504,
      name: 'AgentDomainError',
    });
    expect(isDomainError(error)).toBe(true);
  });

  it('exposes separate domains without requiring runtime-specific errors', () => {
    expect(new DocumentDomainError('DOCUMENT_INVALID')).toBeInstanceOf(Error);
    expect(new UploadDomainError('UPLOAD_TOO_LARGE')).toBeInstanceOf(Error);
    expect(new ExportDomainError('EXPORT_TIMEOUT')).toBeInstanceOf(Error);
  });
});
