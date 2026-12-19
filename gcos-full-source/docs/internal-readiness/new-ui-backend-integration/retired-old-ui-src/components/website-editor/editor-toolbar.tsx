'use client';

/** Top toolbar for the editor. Undo/redo are disabled (not faked) in W1-B. */
import Link from 'next/link';
import type { SaveState } from './use-editor';

export type Device = 'desktop' | 'tablet' | 'mobile';

export function EditorToolbar({
  siteName,
  slug,
  saveState,
  device,
  onDevice,
  onPreview,
  onPublish,
  onUnpublish,
  onVersionHistory,
  onPages,
  onSettings,
  onTemplates,
  published,
  undoDisabled,
  redoDisabled,
  onUndo,
  onRedo,
}: {
  siteName: string;
  slug: string;
  saveState: SaveState;
  device: Device;
  onDevice: (d: Device) => void;
  onPreview: () => void;
  onPublish: () => void;
  onUnpublish: () => void;
  onVersionHistory: () => void;
  /** W2: real backend-backed page management / settings / template dialogs. */
  onPages: () => void;
  onSettings: () => void;
  onTemplates: () => void;
  published: boolean;
  undoDisabled: boolean;
  redoDisabled: boolean;
  onUndo: () => void;
  onRedo: () => void;
}) {
  const saveLabel: Record<SaveState, string> = {
    saved: '已保存',
    saving: '保存中…',
    dirty: '有未保存修改',
    error: '保存失败',
  };
  return (
    <div className="wb-toolbar">
      <div className="wb-tool-left">
        <Link href="/dashboard" className="btn btn-ghost btn-sm">
          ← 返回
        </Link>
        <span className="wb-tool-divider" />
        <strong className="wb-tool-title">{siteName}</strong>
        <span className="wb-tool-slug">/w/{slug}</span>
      </div>
      <div className="wb-tool-center">
        <span className={`wb-save-pill state-${saveState}`}>
          <span className="wb-save-dot" /> {saveLabel[saveState]}
        </span>
      </div>
      <div className="wb-tool-right">
        <button
          className="btn btn-icon btn-ghost"
          title="撤销"
          disabled={undoDisabled}
          onClick={onUndo}
        >
          ↶
        </button>
        <button
          className="btn btn-icon btn-ghost"
          title="重做"
          disabled={redoDisabled}
          onClick={onRedo}
        >
          ↷
        </button>
        <span className="wb-tool-divider" />
        <div className="wb-device-switch">
          {(['desktop', 'tablet', 'mobile'] as Device[]).map((d) => (
            <button
              key={d}
              className={device === d ? 'on' : ''}
              onClick={() => onDevice(d)}
              title={{ desktop: '桌面', tablet: '平板', mobile: '手机' }[d]}
            >
              {{ desktop: '🖥', tablet: '▭', mobile: '▯' }[d]}
            </button>
          ))}
        </div>
        <button className="btn btn-ghost btn-sm" onClick={onPreview}>
          预览
        </button>
        <button className="btn btn-ghost btn-sm" onClick={onPages}>
          页面管理
        </button>
        <button className="btn btn-ghost btn-sm" onClick={onTemplates}>
          模板
        </button>
        <button className="btn btn-ghost btn-sm" onClick={onSettings}>
          站点设置
        </button>
        <button className="btn btn-ghost btn-sm" onClick={onVersionHistory}>
          版本历史 / 回滚
        </button>
        {published && (
          <button className="btn btn-ghost btn-sm" onClick={onUnpublish}>
            取消发布
          </button>
        )}
        <button className="btn btn-sm" onClick={onPublish}>
          发布网站
        </button>
      </div>
    </div>
  );
}
