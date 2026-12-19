'use client';

/**
 * Publish confirmation dialog. Distinguishes BLOCKING errors (cannot publish),
 * WARNINGS (may publish, must acknowledge) and OK. After success shows the
 * public /w/{slug} address, which is available once publishing succeeds.
 */
import { useState } from 'react';
import type { PublishResultView } from '../../lib/website-api';
import { useDialogFocus } from './use-dialog-focus';

export interface PublishCheck {
  blockers: string[];
  warnings: string[];
}

export function PublishDialog({
  open,
  slug,
  check,
  hasUnsaved,
  publishing,
  result,
  onClose,
  onConfirm,
}: {
  open: boolean;
  slug: string;
  check: PublishCheck;
  hasUnsaved: boolean;
  publishing: boolean;
  result: PublishResultView | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [ack, setAck] = useState(false);
  const dialogRef = useDialogFocus(open, onClose);
  if (!open) return null;
  const blockers = [...check.blockers];
  if (hasUnsaved) blockers.unshift('存在未保存的修改，请先保存后再发布');
  const canPublish = blockers.length === 0 && !publishing && !result;
  const needAck = check.warnings.length > 0 && !ack;

  const publicUrl = `/w/${slug}`;

  return (
    <div className="wb-modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="wb-modal wb-publish-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="发布网站"
      >
        <div className="wb-modal-head">
          <div>
            <strong>发布网站</strong>
            <p className="wb-modal-sub">发布前检查</p>
          </div>
          <button className="btn btn-icon btn-ghost" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>
        <div className="wb-publish-body">
          {result ? (
            <div className="wb-publish-success">
              <div className="wb-success-icon">✓</div>
              <strong>发布成功</strong>
              <p>当前发布版本已生效，公开索引已同步。</p>
              <div className="wb-url-box">
                <span>{publicUrl}</span>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    void navigator.clipboard?.writeText(`${window.location.origin}${publicUrl}`)
                  }
                >
                  复制链接
                </button>
              </div>
              <div className="alert alert-success" style={{ marginTop: 12 }}>
                公开地址 <code>{publicUrl}</code> 现已可用，访客可通过该地址访问本次发布内容。
              </div>
              <div className="wb-modal-foot" style={{ padding: 0, marginTop: 16 }}>
                <span />
                <button className="btn btn-sm" onClick={onClose}>
                  完成
                </button>
              </div>
            </div>
          ) : (
            <>
              {blockers.length > 0 && (
                <div className="wb-check-block bad">
                  <strong>阻断错误 · 无法发布</strong>
                  <ul>
                    {blockers.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                </div>
              )}
              {check.warnings.length > 0 && (
                <div className="wb-check-block warn">
                  <strong>警告 · 可发布但请知悉</strong>
                  <ul>
                    {check.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                  <label className="wb-ack">
                    <input
                      type="checkbox"
                      checked={ack}
                      onChange={(e) => setAck(e.target.checked)}
                    />
                    我已了解以上警告，仍要发布
                  </label>
                </div>
              )}
              {blockers.length === 0 && check.warnings.length === 0 && (
                <div className="wb-check-block ok">
                  <strong>检查通过 · 可以直接发布</strong>
                  <p>存在有效首页，Block 与商品/图片引用有效，无未保存修改。</p>
                </div>
              )}
            </>
          )}
        </div>
        {!result && (
          <div className="wb-modal-foot">
            <span className="subtle">发布地址：{publicUrl}（发布成功后可公开访问）</span>
            <div>
              <button className="btn btn-ghost btn-sm" onClick={onClose}>
                取消
              </button>
              <button className="btn btn-sm" disabled={!canPublish || needAck} onClick={onConfirm}>
                {publishing ? '发布中…' : '确认发布'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
