/**
 * Serialized autosave queue — the concurrency guard for W1-B drafts.
 *
 * Problem: debounced saves can overlap. If an older request resolves after a
 * newer one, it may overwrite newer server state. Solution: all sends run in
 * one promise chain (strict order), and when a send starts it dequeues only the
 * LATEST queued snapshot. A monotonic version distinguishes "this send failed"
 * from "a newer edit was queued while sending".
 */
export interface QueueResult {
  sendOk: boolean;
  sentVersion: number;
  error?: string;
  /** True when every queued version has been confirmed saved. */
  current: boolean;
}

const NOOP: QueueResult = { sendOk: true, sentVersion: 0, current: true };

export class AutosaveQueue<T> {
  private chain: Promise<QueueResult> = Promise.resolve(NOOP);
  private pending: T | null = null;
  private pendingVersion = 0;
  private latestVersion = 0;
  private confirmedVersion = 0;

  queue(snapshot: T): number {
    this.latestVersion += 1;
    this.pending = snapshot;
    this.pendingVersion = this.latestVersion;
    return this.latestVersion;
  }

  hasPending(): boolean {
    return this.pending !== null;
  }
  get version(): number {
    return this.latestVersion;
  }
  get confirmed(): number {
    return this.confirmedVersion;
  }

  /** Reset versions/state (e.g. when loading a different page draft). */
  reset(): void {
    this.pending = null;
    this.pendingVersion = 0;
    this.latestVersion = 0;
    this.confirmedVersion = 0;
  }

  flush(sender: (snapshot: T) => Promise<{ ok: boolean; error?: string }>): Promise<QueueResult> {
    this.chain = this.chain.then(async () => {
      if (this.pending === null) {
        return {
          sendOk: true,
          sentVersion: this.latestVersion,
          current: this.confirmedVersion >= this.latestVersion,
        };
      }
      const snapshot = this.pending;
      const version = this.pendingVersion;
      this.pending = null;
      let res: { ok: boolean; error?: string };
      try {
        res = await sender(snapshot);
      } catch (e) {
        res = { ok: false, error: String(e) };
      }
      if (res.ok) {
        this.confirmedVersion = Math.max(this.confirmedVersion, version);
      } else if (this.pending === null) {
        // restore only if no newer snapshot was queued while sending
        this.pending = snapshot;
      }
      return {
        sendOk: res.ok,
        sentVersion: version,
        error: res.error,
        current: this.confirmedVersion >= this.latestVersion,
      };
    });
    return this.chain;
  }
}
