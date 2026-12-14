import { resolveDeploymentEnvironment } from '../common/deployment-environment';

/**
 * Phase 6 D-4 rollout mode for the global MFA enforcement gate.
 *
 * - off     : gate does not evaluate (explicit opt-out only).
 * - shadow  : gate evaluates and audits denials but does not block. This is
 *             the internal Mock-platform default so existing OWNER/ADMIN
 *             flows remain usable while no real MFA factors exist.
 * - enforce : forced roles without an enabled MFA factor are denied. This is
 *             the fail-closed default for production / preproduction.
 *
 * The rollout follows the same shadow -> cutover -> remove pattern approved for
 * the Outbox migration (D-6). An explicit, valid env value always wins; an
 * invalid value fails closed.
 */
export const MFA_ENFORCEMENT_MODES = ['off', 'shadow', 'enforce'] as const;
export type MfaEnforcementMode = (typeof MFA_ENFORCEMENT_MODES)[number];

export const MFA_ENFORCEMENT_MODE_ENV = 'MFA_ENFORCEMENT_MODE';

export function readMfaEnforcementMode(env: NodeJS.ProcessEnv = process.env): MfaEnforcementMode {
  const raw = (env[MFA_ENFORCEMENT_MODE_ENV] ?? '').trim().toLowerCase();
  if (raw) {
    if ((MFA_ENFORCEMENT_MODES as readonly string[]).includes(raw)) {
      return raw as MfaEnforcementMode;
    }
    throw new Error('MFA_ENFORCEMENT_MODE_INVALID');
  }
  const deployment = resolveDeploymentEnvironment(env);
  return deployment === 'production' || deployment === 'preproduction' ? 'enforce' : 'shadow';
}
