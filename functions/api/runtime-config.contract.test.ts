import { describe, expect, it } from 'vitest';

import { ConfigDomainError } from '@underleaf/contracts/errors';
import { readWorkerConfig } from './runtime-config';

describe('Worker runtime configuration contract', () => {
  it('normalizes optional values while preserving the validated environment', () => {
    expect(readWorkerConfig({ APP_ENV: 'preview', FRONTEND_URL: ' https://example.test/ ' })).toEqual({
      environment: 'preview',
      frontendUrl: 'https://example.test/',
    });
  });

  it('allows generic production consumers to validate without unrelated URL settings', () => {
    expect(readWorkerConfig({ APP_ENV: 'production' })).toEqual({ environment: 'production' });
    expect(() => readWorkerConfig({ APP_ENV: 'production' }, { requireFrontendUrl: true })).toThrow(ConfigDomainError);
    expect(() => readWorkerConfig({ APP_ENV: 'qa' })).toThrow(ConfigDomainError);
  });

  it('validates a frontend URL when supplied', () => {
    expect(() => readWorkerConfig({ APP_ENV: 'preview', FRONTEND_URL: '/relative' })).toThrow(ConfigDomainError);
    expect(() => readWorkerConfig({ APP_ENV: 'preview', FRONTEND_URL: 'ftp://example.test' })).toThrow(ConfigDomainError);
    expect(readWorkerConfig({ APP_ENV: 'production', FRONTEND_URL: 'https://example.test' }, { requireFrontendUrl: true })).toEqual({
      environment: 'production',
      frontendUrl: 'https://example.test',
    });
  });
});
