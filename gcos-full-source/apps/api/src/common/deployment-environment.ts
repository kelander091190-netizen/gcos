/**
 * Explicit deployment-environment classification for security-sensitive
 * behaviour. No environment is inferred as development by default.
 *
 * - production-like and preproduction-like environments are treated as
 *   security-sensitive: Mock payment is forbidden and cookies are Secure.
 * - development-like environments are the ONLY environments where Mock payment
 *   can be explicitly enabled.
 * - missing, empty or unrecognised values classify as `unknown`, which fails
 *   closed for both Mock payment and cookie security.
 */

export type DeploymentEnvironment =
  | 'development'
  | 'production'
  | 'preproduction'
  | 'unknown';

/**
 * Founder-approved IR-009: `test`/`testing` are NOT development-like. An
 * externally reachable QA deployment must fail closed unless it explicitly
 * opts into a supported environment value.
 */
const DEVELOPMENT_ENVIRONMENTS: ReadonlySet<string> = new Set([
  'development',
  'dev',
  'local',
]);

const PRODUCTION_ENVIRONMENTS: ReadonlySet<string> = new Set(['production', 'prod']);

const PREPRODUCTION_ENVIRONMENTS: ReadonlySet<string> = new Set([
  'preproduction',
  'pre-production',
  'preprod',
  'staging',
]);

const MOCK_PAYMENT_ENABLED_ENV_KEY = 'MOCK_PAYMENT_ENABLED';
/**
 * Phase 17 P0-01: explicit opt-in for LOCAL_DELIVERED one-time auth tokens.
 * This flag exists ONLY to keep the isolated INTERNAL_SIMULATION test/QA flows
 * working. It is fail-closed: an absent/unknown value NEVER enables simulation
 * delivery, and production/preproduction can never enable it.
 */
const AUTH_TOKEN_SIMULATION_DELIVERY_ENV_KEY = 'AUTH_TOKEN_SIMULATION_DELIVERY';
const NODE_ENV_KEY = 'NODE_ENV';

export interface SessionCookieSecurity {
  readonly httpOnly: true;
  readonly secure: boolean;
  readonly sameSite: 'lax';
}

function normalizeEnvironmentValue(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 ? normalized : undefined;
}

export function resolveDeploymentEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): DeploymentEnvironment {
  const raw = normalizeEnvironmentValue(env[NODE_ENV_KEY]);
  if (raw === undefined) return 'unknown';
  if (DEVELOPMENT_ENVIRONMENTS.has(raw)) return 'development';
  if (PRODUCTION_ENVIRONMENTS.has(raw)) return 'production';
  if (PREPRODUCTION_ENVIRONMENTS.has(raw)) return 'preproduction';
  return 'unknown';
}

/**
 * Mock payment is denied unless BOTH conditions hold:
 *   1. the deployment environment is explicitly development-like; and
 *   2. MOCK_PAYMENT_ENABLED is explicitly the literal `true`.
 *
 * Missing flags, unknown flags, preproduction and production all return false.
 * This function never reads a secret and never starts a payment provider.
 */
export function mockPaymentAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (resolveDeploymentEnvironment(env) !== 'development') return false;
  const flag = normalizeEnvironmentValue(env[MOCK_PAYMENT_ENABLED_ENV_KEY]);
  return flag === 'true';
}

/**
 * Phase 17 P0-01: one-time auth tokens (email verification / password reset /
 * MFA recovery email factor) MUST NOT be exposed through a normal HTTP response
 * in production-like environments. Simulation delivery is permitted ONLY when
 * BOTH conditions hold:
 *   1. the deployment environment is explicitly development-like; and
 *   2. AUTH_TOKEN_SIMULATION_DELIVERY is explicitly the literal `true`.
 *
 * Unknown, missing, preproduction and production values all return false.
 * No token value is ever read or returned by this function.
 */
export function simulationTokenDeliveryAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (resolveDeploymentEnvironment(env) !== 'development') return false;
  // Strict literal: only the exact lowercase `true` opts in. No trimming,
  // no case folding — an anomalous value must never open the simulation path.
  return env[AUTH_TOKEN_SIMULATION_DELIVERY_ENV_KEY] === 'true';
}

/**
 * Cookie security fails closed. Only an explicitly development-like
 * environment yields `secure: false`; every other classification yields
 * `secure: true`, including missing or invalid NODE_ENV.
 */
export function sessionCookieSecurity(
  env: NodeJS.ProcessEnv = process.env,
): SessionCookieSecurity {
  return {
    httpOnly: true,
    secure: resolveDeploymentEnvironment(env) !== 'development',
    sameSite: 'lax',
  };
}
