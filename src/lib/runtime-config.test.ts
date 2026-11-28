import { describe, expect, it } from 'vitest';

import { ConfigDomainError } from '@/contracts/errors';
import { readClientConfig } from './runtime-config';

describe('client runtime configuration contract', () => {
  it('normalizes the API base URL and environment once', () => {
    expect(readClientConfig({
      VITE_APP_ENV: 'preview',
      VITE_API_BASE_URL: 'https://api.example.test/',
    })).toEqual({ environment: 'preview', apiBaseUrl: 'https://api.example.test' });
  });

  it('rejects malformed client configuration', () => {
    expect(() => readClientConfig({ VITE_APP_ENV: 'qa' })).toThrow(ConfigDomainError);
    expect(() => readClientConfig({ VITE_API_BASE_URL: '/api' })).toThrow(ConfigDomainError);
  });
});
