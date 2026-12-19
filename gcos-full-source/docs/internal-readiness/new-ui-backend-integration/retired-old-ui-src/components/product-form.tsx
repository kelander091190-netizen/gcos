'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  createUploadIntent,
  uploadToStorage,
  confirmUpload,
  listFiles,
  rescanFile,
  createProduct,
  updateProduct,
  isOk,
  scanLabel,
  type ProductView,
  type FileView,
} from '../lib/auth-api';
import { IconCheck, IconAlert } from './icons';

type Props = {
  storeId: string;
  initial?: ProductView | null;
};

const CURRENCIES = ['TWD', 'USD', 'CNY', 'HKD', 'JPY', 'EUR', 'SGD', 'GBP'];

export function ProductForm({ storeId, initial }: Props) {
  const router = useRouter();
  const editing = Boolean(initial);
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [category, setCategory] = useState(initial?.category ?? '');
  const [amount, setAmount] = useState(initial ? (initial.amount_minor / 100).toFixed(2) : '');
  const [currency, setCurrency] = useState(initial?.pricing_currency ?? 'TWD');
  const [type, setType] = useState<'digital' | 'physical'>(
    (initial?.type as 'digital' | 'physical') ?? 'digital',
  );
  const [status, setStatus] = useState<'draft' | 'active'>(
    initial?.status === 'active' ? 'active' : 'draft',
  );
  const [digitalFile, setDigitalFile] = useState<FileView | null>(null);
  const [coverFile, setCoverFile] = useState<FileView | null>(null);

  // Editing an existing product: hydrate the already-linked files from the
  // real file API. Without this, a plain name/price edit would omit the file
  // IDs on save and silently detach the delivery/cover files.
  useEffect(() => {
    if (!initial || (!initial.digital_file_id && !initial.cover_file_id)) return;
    let active = true;
    void (async () => {
      const r = await listFiles();
      if (!active || !isOk(r)) return;
      if (initial.digital_file_id) {
        const f = r.data.find((x) => x.id === initial.digital_file_id);
        if (f) setDigitalFile(f);
      }
      if (initial.cover_file_id) {
        const f = r.data.find((x) => x.id === initial.cover_file_id);
        if (f) setCoverFile(f);
      }
    })();
    return () => {
      active = false;
    };
  }, [initial?.id, initial?.digital_file_id, initial?.cover_file_id]);
  const [uploading, setUploading] = useState<'digital' | 'cover' | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  /** Poll a file until the server-side scan reaches a terminal state. */
  async function awaitScan(fileId: string): Promise<FileView> {
    for (let i = 0; i < 60; i += 1) {
      const r = await listFiles();
      if (isOk(r)) {
        const f = r.data.find((x) => x.id === fileId);
        if (
          f &&
          f.status !== 'scanning' &&
          f.scan_status !== 'scanning' &&
          f.scan_status !== 'pending'
        )
          return f;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    const r = await listFiles();
    const f = isOk(r) ? r.data.find((x) => x.id === fileId) : undefined;
    return f ?? ({ status: 'quarantined', scan_status: 'error' } as FileView);
  }

  async function uploadFile(file: File, purpose: 'product_cover' | 'digital_delivery') {
    setError('');
    setSuccess('');
    setUploading(purpose === 'product_cover' ? 'cover' : 'digital');
    setProgress(0);
    try {
      const intent = await createUploadIntent({
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        purpose,
      });
      if (!isOk(intent)) {
        setError(intent.error.message);
        return;
      }
      await uploadToStorage(intent.data, file, setProgress);
      setSuccess('字节已上传，等待服务端病毒扫描…');
      const confirmed = await confirmUpload(intent.data.file.id, {
        sizeBytes: file.size,
        contentType: file.type || 'application/octet-stream',
      });
      if (!isOk(confirmed)) {
        setError(confirmed.error.message);
        return;
      }
      const scanned = await awaitScan(confirmed.data.id);
      if (purpose === 'product_cover') setCoverFile(scanned);
      else setDigitalFile(scanned);
      const label = scanLabel(scanned);
      if (label.tone === 'ok') setSuccess(`文件「${file.name}」已通过安全扫描，可发布`);
      else setError(`文件「${file.name}」${label.text}，不可用于商品`);
    } catch (e) {
      setError(`上传失败：${(e as Error).message}`);
    } finally {
      setUploading(null);
      setProgress(0);
    }
  }

  async function retryScan(purpose: 'cover' | 'digital', fileId: string) {
    setError('');
    setSuccess('');
    const r = await rescanFile(fileId);
    if (!isOk(r)) {
      setError(r.error.message);
      return;
    }
    const scanned = await awaitScan(fileId);
    if (purpose === 'cover') setCoverFile(scanned);
    else setDigitalFile(scanned);
    const label = scanLabel(scanned);
    setSuccess(label.tone === 'ok' ? `重新扫描通过：${label.text}` : `重新扫描结果：${label.text}`);
  }

  function parseAmount(): number | null {
    if (!/^\d+(\.\d{1,2})?$/.test(amount)) return null;
    const [major, minor = ''] = amount.split('.');
    const minorPadded = (minor + '00').slice(0, 2);
    const result = Number(major) * 100 + Number(minorPadded);
    return Number.isSafeInteger(result) ? result : null;
  }

  async function save() {
    setError('');
    setSuccess('');
    const amountMinor = parseAmount();
    if (amountMinor === null) {
      setError('价格必须是有效金额（最多两位小数）');
      return;
    }
    if (!name.trim()) {
      setError('商品名称不能为空');
      return;
    }
    // Only scanned-clean files may be attached/published (server enforces too).
    if (digitalFile && scanLabel(digitalFile).tone !== 'ok') {
      setError('交付文件尚未通过安全扫描，不能发布');
      return;
    }
    if (coverFile && scanLabel(coverFile).tone !== 'ok') {
      setError('封面文件尚未通过安全扫描，不能发布');
      return;
    }
    setSaving(true);
    // UpdateProductDto accepts only editable fields (no storeId/type) because
    // the global ValidationPipe uses forbidNonWhitelisted. Ownership/type are
    // fixed at creation and never re-sent by the client.
    const effectiveStatus = type === 'physical' ? 'draft' : status;
    const common = {
      name: name.trim(),
      description: description || undefined,
      category: category || undefined,
      amountMinor,
      pricingCurrency: currency,
      digitalFileId: digitalFile?.id ?? initial?.digital_file_id ?? undefined,
      coverFileId: coverFile?.id ?? initial?.cover_file_id ?? undefined,
    };
    const r = initial
      ? await updateProduct(initial.id, common)
      : await createProduct({ ...common, storeId, type, status: effectiveStatus } as never);
    setSaving(false);
    if (isOk(r)) {
      router.push('/dashboard/products');
      router.refresh();
    } else {
      setError(r.error.message);
    }
  }

  return (
    <>
      <div className="page-header">
        <h1>{editing ? '编辑商品' : '新建商品'}</h1>
        <p className="muted">
          {editing
            ? '修改商品资料与价格（币种遵循定价语义）。'
            : '创建一个新商品，文件存入私有对象存储。'}
        </p>
      </div>

      {error && (
        <div className="alert alert-error">
          <IconAlert size={15} /> {error}
        </div>
      )}
      {success && (
        <div className="alert alert-success">
          <IconCheck size={15} /> {success}
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h2>基本信息</h2>
        </div>
        <div className="form">
          <div className="field">
            <label htmlFor="pname">商品名称</label>
            <input
              id="pname"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：品牌设计模板包"
            />
          </div>
          <div className="field">
            <label htmlFor="pdesc">商品描述</label>
            <textarea
              id="pdesc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              placeholder="描述商品内容与交付方式"
            />
          </div>
          <div className="field">
            <label htmlFor="pcat">商品分类</label>
            <input
              id="pcat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="例如：设计素材"
            />
          </div>
          <div
            className="field-row"
            style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}
          >
            <div className="field">
              <label htmlFor="pamount">价格（{currency}）</label>
              <input
                id="pamount"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                placeholder="0.00"
              />
              <span className="field-hint">
                以最小货币单位存储整数，禁止浮点运算（M0 invariant 12）
              </span>
            </div>
            <div className="field">
              <label htmlFor="pcurrency">定价币种</label>
              <select id="pcurrency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div
            className="field-row"
            style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}
          >
            <div className="field">
              <label htmlFor="ptype">商品类型</label>
              <select
                id="ptype"
                value={type}
                onChange={(e) => {
                  const next = e.target.value as 'digital' | 'physical';
                  setType(next);
                  if (next === 'physical') setStatus('draft');
                }}
              >
                <option value="digital">数字商品</option>
                <option value="physical">实体商品</option>
              </select>
            </div>
            {!editing && (
              <div className="field">
                <label htmlFor="initial-status">初始状态</label>
                <select
                  id="initial-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'draft' | 'active')}
                >
                  <option value="draft">草稿</option>
                  <option value="active" disabled={type === 'physical'}>
                    立即上架
                  </option>
                </select>
                {type === 'physical' && (
                  <span className="field-hint">实体商品暂不支持公开上架；请先保存为草稿。</span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <div className="card-head">
          <h2>商品文件（私有存储）</h2>
        </div>
        <div className="form">
          <div className="field">
            <label>封面图片</label>
            <input
              id="pcover"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void uploadFile(f, 'product_cover');
              }}
            />
            {coverFile && (
              <span className="field-hint">
                {scanLabel(coverFile).tone === 'ok' ? (
                  <IconCheck size={12} />
                ) : (
                  <IconAlert size={12} />
                )}
                已上传：{coverFile.filename} · {scanLabel(coverFile).text}
              </span>
            )}
            {coverFile && scanLabel(coverFile).tone === 'bad' && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => void retryScan('cover', coverFile.id)}
              >
                重新扫描
              </button>
            )}
          </div>
          {type === 'digital' && (
            <div className="field">
              <label>数字商品交付文件</label>
              <input
                id="pdigital"
                type="file"
                accept=".pdf,.zip,.txt,.csv,.json,image/png,image/jpeg"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadFile(f, 'digital_delivery');
                }}
              />
              {digitalFile && (
                <span className="field-hint">
                  {scanLabel(digitalFile).tone === 'ok' ? (
                    <IconCheck size={12} />
                  ) : (
                    <IconAlert size={12} />
                  )}
                  已上传：{digitalFile.filename} · {scanLabel(digitalFile).text} · SHA-256{' '}
                  {digitalFile.sha256?.slice(0, 16)}…
                </span>
              )}
              {digitalFile && scanLabel(digitalFile).tone === 'bad' && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => void retryScan('digital', digitalFile.id)}
                >
                  重新扫描
                </button>
              )}
            </div>
          )}
          {uploading && (
            <div className="alert">
              正在上传并校验… {progress}%
              <div className="progress">
                <div className="progress-bar" style={{ width: `${progress}%` }} />
              </div>
            </div>
          )}
          <p className="subtle">
            文件经预签名 URL 直传私有 Bucket 后进入隔离区，由内部 ClamAV Worker
            扫描真实对象版本；只有扫描通过且 final 对象校验一致才可下载。SHA-256
            仅用于完整性校验，不等于病毒扫描。浏览器不会获得 MinIO 密钥或 final 写权限。
          </p>
        </div>
      </div>

      <div className="actions" style={{ marginTop: '1rem' }}>
        <button
          className="btn btn-primary"
          type="button"
          onClick={() => void save()}
          disabled={saving || Boolean(uploading)}
        >
          {saving ? '保存中…' : editing ? '保存修改' : '创建商品'}
        </button>
        <button
          className="btn btn-outline"
          type="button"
          onClick={() => router.push('/dashboard/products')}
        >
          取消
        </button>
      </div>
    </>
  );
}
