'use client';

/**
 * Product & image pickers for the editor. Both read REAL tenant data through
 * the W1-A/W1-B APIs. Product price/currency/status are shown from real data
 * only; blocks store IDs, never client-typed prices. Images are previewed via
 * an authorized temporary download URL and stored as file_object IDs.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  listProducts,
  listFiles,
  getDownloadUrl,
  scanLabel,
  isOk,
  type ProductView,
  type FileView,
} from '../../lib/auth-api';
import { formatBytes, isFailedOrSkipped } from '../../lib/file-management';
import { useDialogFocus } from './use-dialog-focus';

export interface PickerProduct {
  id: string;
  name: string;
  amount_minor: number;
  pricing_currency: string;
  status: string;
  cover_file_id: string | null;
}

function money(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat('zh-CN', { style: 'currency', currency }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

export function ProductPicker({
  open,
  multiple,
  selected,
  onClose,
  onConfirm,
  onCreateProduct,
}: {
  open: boolean;
  multiple: boolean;
  selected: string[];
  onClose: () => void;
  onConfirm: (ids: string[]) => void;
  onCreateProduct: () => void;
}) {
  const [products, setProducts] = useState<ProductView[]>([]);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<string[]>(selected);
  const [loading, setLoading] = useState(true);
  const dialogRef = useDialogFocus(open, onClose);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setDraft(selected);
    setLoading(true);
    void listProducts().then((r) => {
      if (!active) return;
      if (isOk(r)) setProducts(r.data);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [open, selected]);

  const filtered = useMemo(
    () => products.filter((p) => p.name.toLowerCase().includes(query.toLowerCase().trim())),
    [products, query],
  );

  function toggle(id: string) {
    setDraft((prev) => {
      if (multiple) return prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      return prev.includes(id) ? [] : [id];
    });
  }

  if (!open) return null;
  return (
    <div className="wb-modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="wb-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="选择商品"
      >
        <div className="wb-modal-head">
          <div>
            <strong>选择{multiple ? '商品' : '商品'}</strong>
            <p className="wb-modal-sub">仅显示当前店铺的真实商品，价格来自商品数据</p>
          </div>
          <button className="btn btn-icon btn-ghost" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>
        <div className="wb-modal-tools">
          <input
            className="input"
            placeholder="搜索商品名称…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="btn btn-sm" onClick={onCreateProduct}>
            + 新建商品
          </button>
        </div>
        <div className="wb-picker-list">
          {loading ? (
            <p className="loading">
              <span className="spinner" /> 加载商品…
            </p>
          ) : filtered.length === 0 ? (
            <div className="wb-picker-empty">
              <span>暂无商品，先去创建一个真实商品吧</span>
              <button className="btn btn-sm" onClick={onCreateProduct}>
                新建商品
              </button>
            </div>
          ) : (
            filtered.map((p) => {
              const on = draft.includes(p.id);
              const scan = p.status === 'active';
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`wb-picker-row ${on ? 'on' : ''}`}
                  onClick={() => toggle(p.id)}
                >
                  <span className={`wb-check ${on ? 'on' : ''}`}>{on ? '✓' : ''}</span>
                  <span className="wb-picker-main">
                    <span className="wb-picker-name">{p.name}</span>
                    <span className="wb-picker-meta">
                      {money(p.amount_minor, p.pricing_currency)} · {p.pricing_currency}
                      <span className={`wb-status-dot ${scan ? 'ok' : 'muted'}`} />
                      {scan ? '在售' : p.status === 'draft' ? '草稿' : '已归档'}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>
        <div className="wb-modal-foot">
          <span className="subtle">已选 {draft.length} 项</span>
          <div>
            <button className="btn btn-ghost btn-sm" onClick={onClose}>
              取消
            </button>
            <button className="btn btn-sm" onClick={() => onConfirm(draft)}>
              确认选择
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ImagePicker({
  open,
  multiple,
  selected,
  onClose,
  onConfirm,
}: {
  open: boolean;
  multiple: boolean;
  selected: string[];
  onClose: () => void;
  onConfirm: (ids: string[]) => void;
}) {
  const [files, setFiles] = useState<FileView[]>([]);
  const [draft, setDraft] = useState<string[]>(selected);
  const [loading, setLoading] = useState(true);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const dialogRef = useDialogFocus(open, onClose);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setDraft(selected);
    setLoading(true);
    void listFiles().then(async (r) => {
      if (!active) return;
      if (!isOk(r)) {
        setLoading(false);
        return;
      }
      // Only usable images: available + clean + not failed/skipped, image content type.
      const usable = r.data.filter(
        (f: FileView) =>
          f.status === 'available' &&
          f.scan_status === 'clean' &&
          f.content_type.startsWith('image/') &&
          !isFailedOrSkipped(f),
      );
      setFiles(usable);
      setLoading(false);
      // Fetch authorized temporary preview URLs (not raw object keys).
      const entries = await Promise.all(
        usable.map(async (f: FileView) => {
          const u = await getDownloadUrl(f.id);
          return [f.id, isOk(u) ? u.data.download_url : ''] as const;
        }),
      );
      if (active) setThumbs(Object.fromEntries(entries.filter(([, v]) => v)));
    });
    return () => {
      active = false;
    };
  }, [open, selected]);

  function toggle(id: string) {
    setDraft((prev) => {
      if (multiple) return prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      return prev.includes(id) ? [] : [id];
    });
  }

  if (!open) return null;
  return (
    <div className="wb-modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="wb-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="选择图片"
      >
        <div className="wb-modal-head">
          <div>
            <strong>选择图片</strong>
            <p className="wb-modal-sub">来自文件库，仅显示可用且扫描通过的图片</p>
          </div>
          <button className="btn btn-icon btn-ghost" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>
        <div className="wb-picker-list wb-image-grid">
          {loading ? (
            <p className="loading">
              <span className="spinner" /> 加载图片…
            </p>
          ) : files.length === 0 ? (
            <div className="wb-picker-empty">
              <span>文件库中暂无可用图片</span>
            </div>
          ) : (
            files.map((f) => {
              const on = draft.includes(f.id);
              const scan = scanLabel(f);
              return (
                <button
                  key={f.id}
                  type="button"
                  className={`wb-img-tile ${on ? 'on' : ''}`}
                  onClick={() => toggle(f.id)}
                >
                  {thumbs[f.id] ? (
                    <img src={thumbs[f.id]} alt="" />
                  ) : (
                    <div className="wb-img-no">无预览</div>
                  )}
                  <span className="wb-img-name" title={f.filename}>
                    {f.filename}
                  </span>
                  <span className="wb-img-meta">
                    {formatBytes(f.size_bytes)} · {scan.text}
                  </span>
                  <span className={`wb-check corner ${on ? 'on' : ''}`}>{on ? '✓' : ''}</span>
                </button>
              );
            })
          )}
        </div>
        <div className="wb-modal-foot">
          <span className="subtle">已选 {draft.length} 项 · 使用授权临时链接预览</span>
          <div>
            <button className="btn btn-ghost btn-sm" onClick={onClose}>
              取消
            </button>
            <button className="btn btn-sm" onClick={() => onConfirm(draft)}>
              确认选择
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
