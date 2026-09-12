import { ConfigDomainError } from '@underleaf/contracts/errors';
import { parseAppEnvironment, type AppEnvironment } from '@underleaf/contracts/config/policy';

export interface WorkerConfigInput {
  APP_ENV?: string;
  FRONTEND_URL?: string;
}

export interface WorkerRuntimeConfig {
  environment: AppEnvironment;
  frontendUrl?: string;
}

export interface WorkerConfigOptions {
  requireFrontendUrl?: boolean;
}

/** Validate non-secret Worker settings once at the request/bootstrap edge. */
export function readWorkerConfig(input: WorkerConfigInput, options: WorkerConfigOptions = {}): WorkerRuntimeConfig {
  let environment: AppEnvironment;
  try {
    environment = parseAppEnvironment(input.APP_ENV);
  } catch (error) {
    throw new ConfigDomainError(error instanceof Error ? error.message : 'Invalid Worker configuration', { cause: error });
  }

  const frontendUrl = input.FRONTEND_URL?.trim() || undefined;
  if (frontendUrl) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(frontendUrl);
    } catch (error) {
      throw new ConfigDomainError('FRONTEND_URL must be an absolute URL', { cause: error });
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new ConfigDomainError('FRONTEND_URL must use HTTP or HTTPS');
    }
  }
  if (options.requireFrontendUrl && !frontendUrl) {
    throw new ConfigDomainError('FRONTEND_URL is required in production');
  }

  return { environment, frontendUrl };
}
