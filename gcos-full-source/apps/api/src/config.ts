/** Environment configuration with validation. Secrets are never hardcoded. */
import { requireRateLimitKeySecret } from './common/rate-limit/rate-limit-rule';

export interface ApiConfig {
  port: number;
  prefix: string;
  version: string;
  nodeEnv: string;
}

function requireEnv(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function loadConfig(): ApiConfig {
  const port = Number(requireEnv('API_PORT', '3001'));
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('API_PORT must be a valid TCP port');
  }
  const prefix = requireEnv('API_PREFIX', 'api/v1').replace(/^\/|\/$/g, '');
  // Fail startup when rate-limit key HMAC has no server-side secret. The value
  // is never copied into ApiConfig or logs.
  requireRateLimitKeySecret();
  return {
    port,
    prefix,
    version: requireEnv('API_VERSION', '0.1.0-m1a1'),
    // Security-sensitive callers must use resolveDeploymentEnvironment().
    // `unknown` prevents generic startup code from silently behaving as dev.
    nodeEnv: requireEnv('NODE_ENV', 'unknown'),
  };
}
