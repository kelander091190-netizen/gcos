'use client';

/** Full-site preview modal. Uses the SAME BlockRenderer as the editor canvas. */
import type { Block } from '../../lib/website-blocks';
import type { ThemeTokens } from '../../lib/website-api';
import { BlockRenderer, type RenderContext } from './block-renderer';
import { useDialogFocus } from './use-dialog-focus';

export function PreviewModal({
  blocks,
  theme,
  ctx,
  onClose,
}: {
  blocks: Block[];
  theme: ThemeTokens;
  ctx: RenderContext;
  onClose: () => void;
}) {
  const dialogRef = useDialogFocus(true, onClose);
  return (
    <div className="wb-modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="wb-preview-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="网站预览"
      >
        <div className="wb-preview-head">
          <div>
            <strong>网站预览</strong>
            <span className="wb-modal-sub">与发布页面使用同一渲染器</span>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            关闭 ✕
          </button>
        </div>
        <div className="wb-preview-body">
          <BlockRenderer
            blocks={blocks}
            theme={theme}
            ctx={ctx}
            selectedId={null}
            onSelect={() => {}}
          />
        </div>
      </div>
    </div>
  );
}
