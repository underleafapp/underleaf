import { ConfigDomainError } from '@/contracts/errors';
import { parseAppEnvironment, type AppEnvironment } from '@underleaf/contracts/config/policy';

export interface ClientConfigInput {
  [key: string]: unknown;
  VITE_API_BASE_URL?: unknown;
  VITE_APP_ENV?: unknown;
}

export interface ClientRuntimeConfig {
  environment: AppEnvironment;
  apiBaseUrl?: string;
}

/** Read and validate Vite-provided configuration at the browser edge. */
export function readClientConfig(input: ClientConfigInput = import.meta.env): ClientRuntimeConfig {
  let environment: AppEnvironment;
  try {
    environment = parseAppEnvironment(input.VITE_APP_ENV);
  } catch (error) {
    throw new ConfigDomainError(error instanceof Error ? error.message : 'Invalid client configuration', { cause: error });
  }

  const rawApiBaseUrl = typeof input.VITE_API_BASE_URL === 'string'
    ? input.VITE_API_BASE_URL.trim()
    : '';
  if (!rawApiBaseUrl) return { environment };

  let apiBaseUrl: URL;
  try {
    apiBaseUrl = new URL(rawApiBaseUrl);
  } catch (error) {
    throw new ConfigDomainError('VITE_API_BASE_URL must be an absolute URL', { cause: error });
  }
  if (apiBaseUrl.protocol !== 'http:' && apiBaseUrl.protocol !== 'https:') {
    throw new ConfigDomainError('VITE_API_BASE_URL must use HTTP or HTTPS');
  }

  return { environment, apiBaseUrl: apiBaseUrl.toString().replace(/\/$/, '') };
}
