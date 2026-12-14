/**
 * Work package D — alert delivery boundary with NO external I/O.
 *
 * This transport intentionally delivers nothing: there is no network, no SMTP
 * and no HTTP client here. It exists so the recovery orchestrator can exercise
 * the outbox lease/fencing/dead-letter protocol in a Mock/Sandbox runtime
 * without contacting any external system. External transports remain outside
 * the current authorization.
 */
import type { AlertTransport } from '../alert-outbox.relay';
import type { AlertRecord } from '../types';

export const NOOP_ALERT_TRANSPORT_MODE = 'NOOP_NO_EXTERNAL_IO' as const;

export class NoopAlertTransport implements AlertTransport {
  readonly mode: typeof NOOP_ALERT_TRANSPORT_MODE = NOOP_ALERT_TRANSPORT_MODE;

  async send(_alert: AlertRecord): Promise<void> {
    // Intentionally empty. The alert stays recorded in the outbox; delivery is
    // a no-op and no external channel is ever constructed or invoked.
    return;
  }
}
