import { simulationTokenDeliveryAllowed } from '../common/deployment-environment';

/**
 * Phase 17 P0-01: safe one-time-token delivery boundary.
 *
 * A generated token is a SECRET. It must never be written to an HTTP response,
 * an audit row, or an error message in a production-like environment. The only
 * supported production path is a notification transport (real email) which is
 * NOT authorized in this program; until then, non-simulation delivery is
 * SUPPRESSED and the token is discarded from the response surface. The token
 * digest remains persisted in DB so a future trusted transport can deliver it
 * without changing token semantics.
 *
 * `LOCAL_DELIVERED` is an EXPLICIT, fail-closed test/QA channel: it requires
 * both a development-like environment and a literal opt-in flag. Missing or
 * unknown values never enable it.
 */
export type OneTimeTokenPurpose =
  | 'email_verification'
  | 'password_reset'
  | 'mfa_recovery_email'
  // Phase 21B+22 Workstream B: merchant team invitation token. Additive only;
  // no email transport change and no new delivery channel is introduced.
  | 'team_invitation';

export type TokenDeliveryResult =
  | {
      mode: 'LOCAL_DELIVERED';
      token: string;
      note: string;
    }
  | {
      mode: 'SUPPRESSED';
      note: string;
    };

/**
 * Decide how a one-time token is surfaced to the caller. This function NEVER
 * logs, persists, or serializes the token; it only selects the delivery mode.
 */
export function deliverOneTimeToken(
  token: string,
  purpose: OneTimeTokenPurpose,
  env: NodeJS.ProcessEnv = process.env,
): TokenDeliveryResult {
  if (simulationTokenDeliveryAllowed(env)) {
    return {
      mode: 'LOCAL_DELIVERED',
      token,
      note: `INTERNAL_SIMULATION: ${purpose} token returned to caller; no real email sent.`,
    };
  }
  // Production / preproduction / unknown: no secret in any response surface.
  // A real notification transport is not authorized and is not connected.
  return {
    mode: 'SUPPRESSED',
    note: 'Token delivery suppressed: no simulation channel in this environment; use the authorized notification transport.',
  };
}
