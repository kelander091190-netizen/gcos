import { describe, it, expect } from 'vitest';
import { AutosaveQueue } from './autosave-queue';

type SendResult = { ok: boolean; error?: string };
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('AutosaveQueue — concurrency guard', () => {
  it('sends only the latest queued snapshot when multiple edits happen before send', async () => {
    const q = new AutosaveQueue<number>();
    const sent: number[] = [];
    q.queue(1);
    q.queue(2);
    q.queue(3);
    await q.flush(async (snap) => {
      sent.push(snap);
      return { ok: true };
    });
    expect(sent).toEqual([3]); // latest wins; older snapshots never sent
    expect(q.confirmed).toBe(3);
    expect(q.hasPending()).toBe(false);
  });

  it('an edit made DURING an in-flight send is sent by the next flush, not lost', async () => {
    const q = new AutosaveQueue<number>();
    const slow = deferred<SendResult>();
    const sent: number[] = [];
    q.queue(1);
    // while send #1 is in flight, a newer edit is queued
    const p1 = q.flush(async (snap) => {
      sent.push(snap);
      q.queue(2);
      return slow.promise;
    });
    const p2 = q.flush(async (snap) => {
      sent.push(snap);
      return { ok: true };
    });
    slow.resolve({ ok: true });
    await Promise.all([p1, p2]);
    expect(sent).toEqual([1, 2]); // serialized, newest sent second
    expect(q.confirmed).toBe(2);
    expect(q.hasPending()).toBe(false);
  });

  it('an older in-flight result is never marked current after a newer version', async () => {
    const q = new AutosaveQueue<number>();
    const slow = deferred<SendResult>();
    q.queue(1);
    const pOld = q.flush(async () => {
      q.queue(2);
      return slow.promise;
    });
    const pNew = q.flush(async () => ({ ok: true }));
    slow.resolve({ ok: true });
    const [rOld, rNew] = await Promise.all([pOld, pNew]);
    expect(rOld.current).toBe(false); // version 1 resolved but version 2 exists
    expect(rNew.current).toBe(true);
    expect(q.confirmed).toBe(2);
  });

  it('on failure restores pending so a manual retry can resend', async () => {
    const q = new AutosaveQueue<number>();
    q.queue(7);
    const r1 = await q.flush(async () => ({ ok: false, error: '网络错误' }));
    expect(r1.sendOk).toBe(false);
    expect(q.hasPending()).toBe(true);
    const sent: number[] = [];
    const r2 = await q.flush(async (snap) => {
      sent.push(snap);
      return { ok: true };
    });
    expect(r2.sendOk).toBe(true);
    expect(sent).toEqual([7]);
    expect(q.hasPending()).toBe(false);
  });

  it('a newer queued snapshot is not lost when an older send fails', async () => {
    const q = new AutosaveQueue<number>();
    const fail = deferred<SendResult>();
    q.queue(1);
    const p1 = q.flush(async () => {
      q.queue(2);
      return fail.promise;
    });
    fail.resolve({ ok: false, error: 'boom' });
    await p1;
    expect(q.hasPending()).toBe(true);
    const sent: number[] = [];
    await q.flush(async (snap) => {
      sent.push(snap);
      return { ok: true };
    });
    expect(sent).toEqual([2]); // failed old snapshot (1) not resent; newer (2) sent
  });

  it('reset clears state for a different page draft', () => {
    const q = new AutosaveQueue<number>();
    q.queue(5);
    q.reset();
    expect(q.version).toBe(0);
    expect(q.confirmed).toBe(0);
    expect(q.hasPending()).toBe(false);
  });
});
