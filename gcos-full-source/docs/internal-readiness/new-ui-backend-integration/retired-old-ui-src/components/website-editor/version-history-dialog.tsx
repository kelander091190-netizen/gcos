'use client';

/**
 * Version history and rollback for the published website.
 * The API only supports rolling back to the immediately previous release;
 * this dialog never offers arbitrary release selection.
 */
import { useEffect, useRef, useState } from 'react';
import { isOk } from '../../lib/auth-api';
import {
  listReleases,
  rollbackWebsite,
  type WebsitePublishView,
  type WebsiteReleaseView,
} from '../../lib/website-api';
import { AsyncError, AsyncLoading } from '../async-state';
import { useDialogFocus } from './use-dialog-focus';

export function VersionHistoryDialog({
  open,
  websiteId,
  publish,
  onClose,
  onRolledBack,
}: {
  open: boolean;
  websiteId: string;
  publish: WebsitePublishView | null;
  onClose: () => void;
  onRolledBack: (next: WebsitePublishView) => void;
}) {
  const [releases, setReleases] = useState<WebsiteReleaseView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [rollError, setRollError] = useState('');
  const [done, setDone] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  // P18-C: shared focus trap (Tab/Shift+Tab, Escape, focus restoration).
  const dialogRef = useDialogFocus(open, onClose, closeButtonRef);

  useEffect(() => {
    if (!open || !websiteId) return;
    let active = true;
    setLoading(true);
    setError('');
    (async () => {
      const r = await listReleases(websiteId);
      if (!active) return;
      setLoading(false);
      if (!isOk(r)) setError(r.error.message);
      else setReleases(r.data);
    })();
    return () => {
      active = false;
    };
  }, [open, websiteId, reload]);

  if (!open) return null;

  const canRollback = publish?.previous_release_id != null;
  const currentId = publish?.current_release_id ?? null;
  const previousId = publish?.previous_release_id ?? null;

  async function doRollback() {
    setRolling(true);
    setRollError('');
    const r = await rollbackWebsite(websiteId);
    setRolling(false);
    if (!isOk(r)) {
      setRollError(r.error.message);
      return;
    }
    setConfirming(false);
    setDone(true);
    onRolledBack(r.data);
    setReload((n) => n + 1);
  }

  return (
    <div className="wb-modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="wb-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="版本历史"
      >
        <div className="wb-modal-head">
          <div>
            <strong>版本历史</strong>
            <p className="wb-modal-sub">仅支持回滚到上一版本，历史记录不删除</p>
          </div>
          <button
            ref={closeButtonRef}
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label="关闭"
          >
            ✕
          </button>
        </div>
        <div className="wb-publish-body">
          {done && <div className="wb-check-block ok">已回滚到上一版本，公开访问内容已更新。</div>}
          {rollError && (
            <AsyncError
              message={`回滚失败：${rollError}`}
              onRetry={() => void doRollback()}
              retryLabel="重试回滚"
            />
          )}
          {loading ? (
            <AsyncLoading label="版本历史加载中…" />
          ) : error ? (
            <AsyncError
              message={`版本历史加载失败：${error}`}
              onRetry={() => setReload((n) => n + 1)}
            />
          ) : releases.length === 0 ? (
            <p className="muted">暂无发布版本。发布网站后即可在此查看历史。</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
              {releases.map((r) => (
                <li key={r.id} className="wb-check-block" style={{ margin: 0 }}>
                  <div>
                    <strong>{r.release_no}</strong>
                    <span className="subtle"> · {new Date(r.created_at).toLocaleString()}</span>
                  </div>
                  <div className="subtle">{r.note || '无发布说明'}</div>
                  <div style={{ marginTop: 6 }}>
                    {r.id === currentId && <span className="badge badge-mint">当前版本</span>}
                    {r.id === previousId && <span className="badge">上一版本</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {confirming && (
            <div className="wb-check-block warn">
              <strong>二次确认</strong>
              <p>
                回滚会使公开地址切换到上一版本（{previousId?.slice(0, 12) ?? '未知'}
                …），当前版本仍保留在历史中。
              </p>
              <div className="wb-modal-foot" style={{ padding: 0, marginTop: 10 }}>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => setConfirming(false)}
                  disabled={rolling}
                >
                  取消
                </button>
                <button className="btn btn-sm" onClick={() => void doRollback()} disabled={rolling}>
                  {rolling ? '回滚中…' : '确认回滚'}
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="wb-modal-foot">
          <span className="subtle">仅上一版本可回滚</span>
          <div>
            <button
              className="btn btn-sm"
              onClick={() => {
                setConfirming(true);
                setRollError('');
                setDone(false);
              }}
              disabled={!canRollback || confirming || rolling}
            >
              回滚到上一版本
            </button>
            <button className="btn btn-ghost btn-sm" onClick={onClose}>
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
