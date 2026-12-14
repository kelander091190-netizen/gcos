import type { OpsActor } from './ops.types';

/**
 * Phase31 WS-B Fix #6 — platform notification recipients.
 *
 * Before this fix every platform-scoped notification used the literal
 * `PLATFORM_SUPPORT`, so ALL platform users shared one inbox and there was no
 * way to address an individual operator. We now resolve the recipient on the
 * SERVER:
 *
 *   - A notification caused by a PLATFORM actor is addressed to that real
 *     platform user id (`actor.id`, resolved by the frozen PlatformGuard from
 *     the DB session), giving each operator their own inbox.
 *   - A notification raised by a BUYER/MERCHANT actor has no platform actor to
 *     attribute to, so it is routed to a configurable support-queue principal.
 *     The default preserves the historical `PLATFORM_SUPPORT` shared queue.
 *
 * The shared support queue is retained deliberately (not an oversight): buyer
 * and merchant events are team-owned work items, not messages to one named
 * operator, and no platform actor exists at their enqueue point. Making the
 * principal configurable lets a deployment route the queue to a real platform
 * user/role without a code change. Invalid config fails closed.
 */
export const PLATFORM_RECIPIENT_ENV = 'OPS_PLATFORM_NOTIFICATION_PRINCIPAL';
export const DEFAULT_PLATFORM_SUPPORT_PRINCIPAL = 'PLATFORM_SUPPORT';

export function readPlatformSupportPrincipal(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const raw = (env[PLATFORM_RECIPIENT_ENV] ?? '').trim();
  if (!raw) return DEFAULT_PLATFORM_SUPPORT_PRINCIPAL;
  // Fail closed on malformed config rather than silently addressing nobody.
  if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(raw)) {
    throw new Error('OPS_PLATFORM_NOTIFICATION_PRINCIPAL_INVALID');
  }
  return raw;
}

/** Resolve the platform-side recipient for a notification caused by `actor`. */
export function resolvePlatformRecipient(
  actor: OpsActor,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (actor.scope === 'PLATFORM') {
    // Server-resolved platform user id; never a client-supplied principal.
    if (!actor.id || actor.id.length === 0) {
      throw new Error('OPS_PLATFORM_ACTOR_REQUIRED');
    }
    return actor.id;
  }
  return readPlatformSupportPrincipal(env);
}

/** The inbox principal for the authenticated platform session user. */
export function platformInboxPrincipal(userId: string | undefined): string {
  if (!userId || userId.length === 0) {
    throw new Error('OPS_PLATFORM_ACTOR_REQUIRED');
  }
  return userId;
}
