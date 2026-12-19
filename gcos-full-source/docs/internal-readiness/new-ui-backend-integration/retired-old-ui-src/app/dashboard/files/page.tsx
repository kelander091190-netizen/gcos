'use client';

/**
 * Merchant file management — MVP-04.2A-B2-B2.
 *
 * Presentation-only page over the existing NestJS Files API. No business rules
 * are re-implemented here: status semantics, download authorization and rescan
 * transitions all come from the server. Pure display / orchestration helpers
 * live in ../../../lib/file-management.ts and are unit-tested separately.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  me,
  logout,
  isOk,
  listFiles,
  getFile,
  listProducts,
  getDownloadUrl,
  rescanFile,
  type Identity,
  type FileView,
  type ProductView,
  type ApiResult,
} from '../../../lib/auth-api';
import {
  scanState,
  isFailedOrSkipped,
  isDownloadCandidate,
  isRescanAllowed,
  formatBytes,
  formatTime,
  purposeLabel,
  placeholder,
  findLinkedProducts,
  assocState,
  linkedCount,
  createSingleFlight,
  runRescanFlow,
  ASSOC_NONE_TEXT,
  ASSOC_UNAVAILABLE_TEXT,
  type AssocState,
  type RescanOutcome,
} from '../../../lib/file-management';
import { WorkspaceOverview } from '../../../components/workspace-ui';
import { MerchantShell } from '../../../components/merchant-shell';
import {
  Modal,
  StatusBadge,
  Table,
  Toast,
  type Column,
  type Tone,
} from '../../../components/merchant-ui';
import {
  IconPackage,
  IconArchive,
  IconExternal,
  IconEye,
  IconAlert,
  IconLock,
} from '../../../components/icons';

const STATE_TONE: Record<string, Tone> = {
  ok: 'mint',
  warn: 'amber',
  bad: 'red',
  unknown: 'gray',
};

export default function FilesPage() {
  const router = useRouter();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [files, setFiles] = useState<FileView[]>([]);
  const [productResult, setProductResult] = useState<ApiResult<ProductView[]> | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [reload, setReload] = useState(0);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  // Detail modal state
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FileView | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [confirmRescan, setConfirmRescan] = useState(false);
  const cancelledRef = useRef(false);
  const rescanGuardRef = useRef<ReturnType<typeof createSingleFlight<RescanOutcome>> | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/files');
        return;
      }
      setIdentity(who.data);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  const load = useCallback(async () => {
    setLoading(true);
    setListError(null);
    // Both calls are session/tenant scoped on the server; no tenant id here.
    const [fileResult, products] = await Promise.all([
      listFiles(),
      listProducts({ includeArchived: true }),
    ]);
    setProductResult(products);
    if (!isOk(fileResult)) {
      setFiles([]);
      setListError(fileResult.error.message);
      setLoading(false);
      return;
    }
    // Defensive: server already scopes by tenant; sort by created_at desc.
    setFiles([...fileResult.data].sort((a, b) => b.created_at.localeCompare(a.created_at)));
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, reload]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Stop any polling when the page unmounts.
  useEffect(
    () => () => {
      cancelledRef.current = true;
    },
    [],
  );

  const assoc: AssocState = useMemo(() => assocState(productResult), [productResult]);

  const visibleFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((f) => {
      if (q && !`${f.filename} ${f.id} ${purposeLabel(f.purpose)}`.toLowerCase().includes(q))
        return false;
      if (statusFilter) {
        const matching = f.status === statusFilter || f.scan_status === statusFilter;
        if (!matching) return false;
      }
      return true;
    });
  }, [files, search, statusFilter]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  function openDetail(id: string) {
    setDetailId(id);
    setConfirmRescan(false);
    cancelledRef.current = false;
    // Seed from the list for instant render, then re-read authoritative detail.
    const seed = files.find((f) => f.id === id) ?? null;
    setDetail(seed);
    setDetailError(null);
    setDetailLoading(true);
    (async () => {
      const r = await getFile(id);
      if (cancelledRef.current) return;
      setDetailLoading(false);
      if (!isOk(r)) {
        setDetailError(r.error.message);
        return;
      }
      setDetail(r.data);
    })();
  }

  function closeDetail() {
    cancelledRef.current = true; // stops any in-flight polling loop
    setDetailId(null);
    setDetail(null);
    setConfirmRescan(false);
    setRescanning(false);
  }

  /** Re-read detail from the server after an action, keeping modal in sync. */
  async function refreshDetail(id: string): Promise<FileView | null> {
    const r = await getFile(id);
    if (!isOk(r)) {
      setToast({ ok: false, text: r.error.message });
      return null;
    }
    setDetail(r.data);
    setFiles((prev) => prev.map((f) => (f.id === r.data.id ? r.data : f)));
    return r.data;
  }

  async function download(f: FileView) {
    if (!isDownloadCandidate(f, assoc.state === 'ready' ? assoc.products : [])) {
      setToast({ ok: false, text: '该文件当前不具备下载条件。' });
      return;
    }
    setDownloading(true);
    try {
      const r = await getDownloadUrl(f.id);
      if (!isOk(r)) {
        setToast({ ok: false, text: `下载未获授权：${r.error.message}` });
        return;
      }
      // Only a server-issued short-lived URL may be opened. Never construct it.
      window.open(r.data.download_url, '_blank', 'noopener,noreferrer');
      setToast({
        ok: true,
        text: `已获取安全下载链接（${r.data.expires_in} 秒有效，由服务端签发）。`,
      });
    } finally {
      setDownloading(false);
    }
  }

  function requestRescan(f: FileView) {
    if (!isRescanAllowed(f)) return;
    setConfirmRescan(true);
  }

  async function doRescan(f: FileView) {
    setConfirmRescan(false);
    setRescanning(true);
    cancelledRef.current = false;

    // Single flight: a double click can never submit a second rescan.
    const guard = createSingleFlight<RescanOutcome>(() =>
      runRescanFlow(f.id, {
        rescan: rescanFile,
        getFile,
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        now: () => Date.now(),
        intervalMs: 2000,
        timeoutMs: 60000,
        isCancelled: () => cancelledRef.current,
        onFile: (serverFile) => {
          setDetail((cur) => (cur && cur.id === serverFile.id ? serverFile : cur));
          setFiles((prev) => prev.map((x) => (x.id === serverFile.id ? serverFile : x)));
        },
      }),
    );
    rescanGuardRef.current = guard;
    const result = await guard.run();
    setRescanning(false);

    if (result.skipped) return;
    if (result.error) {
      setToast({ ok: false, text: `重新扫描失败：${result.error}` });
      void refreshDetail(f.id);
      return;
    }
    const outcome = result.value!;
    if (outcome.kind === 'done') {
      const st = scanState(outcome.file.status, outcome.file.scan_status);
      const safe =
        st.kind === 'downloadable'
          ? '扫描通过'
          : st.kind === 'blocked'
            ? '检出风险并拦截'
            : '扫描异常并隔离';
      setToast({
        ok: st.kind === 'downloadable',
        text: `重新扫描完成：${safe}（以服务端状态为准）。`,
      });
    } else if (outcome.kind === 'timeout') {
      setToast({ ok: false, text: '扫描仍在处理中，请稍后刷新。' });
    } else if (outcome.kind === 'cancelled') {
      // User left the detail view; no misleading success message.
      return;
    }
    void refreshDetail(f.id);
  }

  const columns: Column<FileView>[] = [
    {
      title: '文件名',
      render: (f) => (
        <div>
          <div className="ui-cell-main">{f.filename}</div>
          <div className="ui-cell-sub">
            {purposeLabel(f.purpose)} · {formatBytes(f.size_bytes)}
          </div>
        </div>
      ),
    },
    { title: 'Content-Type', render: (f) => <span className="ui-cell-sub">{f.content_type}</span> },
    {
      title: 'status',
      render: (f) => <StatusBadge s={f.status} />,
    },
    {
      title: 'scan_status',
      render: (f) => <StatusBadge s={f.scan_status} />,
    },
    {
      title: '扫描结论',
      render: (f) => {
        const st = scanState(f.status, f.scan_status);
        const raw = isFailedOrSkipped(f) ? `（${f.status} / ${f.scan_status}）` : '';
        return (
          <span className={`ui-badge tone-${STATE_TONE[st.tone]}`}>
            {st.label}
            {raw}
          </span>
        );
      },
    },
    {
      title: '所属商品',
      render: (f) => {
        const count = linkedCount(f.id, assoc);
        return count === null ? (
          <span className="ui-cell-sub">{ASSOC_UNAVAILABLE_TEXT}</span>
        ) : (
          <span>{count} 个</span>
        );
      },
    },
    {
      title: '上传时间',
      render: (f) => <span className="ui-cell-sub">{formatTime(f.created_at)}</span>,
    },
    {
      title: '操作',
      render: (f) => (
        <button
          className="btn btn-outline btn-sm"
          onClick={() => openDetail(f.id)}
          aria-label={`查看文件 ${f.filename} 详情`}
        >
          <IconEye size={14} /> 详情
        </button>
      ),
    },
  ];

  const linked = detail
    ? assoc.state === 'ready'
      ? findLinkedProducts(detail.id, assoc.products)
      : null
    : null;
  const detailState = detail ? scanState(detail.status, detail.scan_status) : null;

  return (
    <MerchantShell email={identity?.email ?? ''} role={identity?.role} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">文件管理</h1>
          <p className="ui-subtitle">
            查看上传文件、双维度扫描状态与商品关联 · 安全下载 · 重新扫描 · 仅本租户文件
          </p>
        </div>
        <div className="ui-head-actions">
          <button className="btn btn-outline btn-sm" onClick={() => setReload((v) => v + 1)}>
            刷新
          </button>
        </div>
      </div>

      <WorkspaceOverview
        items={[
          { label: '全部文件', value: files.length, sub: '本租户可见文件', tone: 'brand' },
          {
            label: '可安全下载',
            value: files.filter((f) => scanState(f.status, f.scan_status).downloadCandidate).length,
            sub: '扫描通过且已关联',
            tone: 'mint',
          },
          {
            label: '扫描中 / 等待',
            value: files.filter((f) => {
              const k = scanState(f.status, f.scan_status).kind;
              return k === 'scanning' || k === 'pending';
            }).length,
            sub: '尚未完成安全扫描',
            tone: 'amber',
          },
          {
            label: '已关联商品',
            value: files.reduce((n, f) => n + (linkedCount(f.id, assoc) ?? 0), 0),
            sub: assoc.state === 'ready' ? '来自商品关联接口' : '关联状态暂不可用',
            tone: 'blue',
          },
        ]}
      />

      <div className="ui-card">
        <div className="ui-card-head">
          <h2>
            全部文件（{visibleFiles.length}
            {visibleFiles.length !== files.length ? ` / ${files.length}` : ''}）
          </h2>
          <div className="ui-head-actions">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索文件名 / ID / 用途"
              aria-label="搜索文件"
              style={{ maxWidth: 240 }}
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="ui-select"
              aria-label="按状态筛选"
            >
              <option value="">全部状态</option>
              <option value="available">available（可用）</option>
              <option value="clean">clean（安全）</option>
              <option value="quarantined">quarantined（隔离）</option>
              <option value="scanning">scanning（扫描中）</option>
              <option value="pending">pending（等待）</option>
              <option value="blocked">blocked（拦截）</option>
              <option value="infected">infected（检出风险）</option>
              <option value="error">error（异常）</option>
              <option value="failed">failed（失败）</option>
              <option value="skipped">skipped（未扫描）</option>
            </select>
          </div>
        </div>
        <div className="ui-card-body flush">
          {loading ? (
            <p className="loading">
              <span className="spinner" /> 加载中…
            </p>
          ) : listError ? (
            <div className="ui-notice amber" style={{ margin: 20 }}>
              <IconAlert size={16} /> <span>文件列表加载失败：{listError}</span>
            </div>
          ) : (
            <Table
              columns={columns}
              rows={visibleFiles}
              empty={
                <div>
                  <IconPackage size={36} />
                  <p>暂无文件</p>
                  <p className="muted">文件由商品上传流程产生。</p>
                </div>
              }
            />
          )}
        </div>
      </div>

      <p className="subtle">
        文件的下载授权、扫描状态与重新扫描均由服务端状态机与 Tenant
        隔离约束；商户端仅作只读展示与受控操作。
      </p>

      <Modal
        open={detailId !== null}
        onClose={closeDetail}
        title={<span>文件详情 · {detail?.filename ?? ''}</span>}
        locked={detailError ?? undefined}
      >
        {detailLoading && !detail ? (
          <p className="loading">
            <span className="spinner" /> 加载详情…
          </p>
        ) : detail && detailState ? (
          <div className="ui-file-detail">
            <div className="ui-file-status-pair">
              <div>
                <span className="ui-file-k">status</span>
                <StatusBadge s={detail.status} />
              </div>
              <div>
                <span className="ui-file-k">scan_status</span>
                <StatusBadge s={detail.scan_status} />
              </div>
              <div>
                <span className="ui-file-k">综合</span>
                <span className={`ui-badge tone-${STATE_TONE[detailState.tone]}`}>
                  {detailState.label}
                </span>
              </div>
            </div>

            {detailState.kind === 'unknown' && (
              <div className="ui-notice amber" style={{ marginTop: 12 }}>
                <IconAlert size={15} />{' '}
                <span>未知/异常状态组合，按原始值展示；不视为扫描通过，不允许下载。</span>
              </div>
            )}
            {isFailedOrSkipped(detail) && (
              <div className="ui-notice amber" style={{ marginTop: 12 }}>
                <IconAlert size={15} />{' '}
                <span>
                  {detail.status === 'failed' ? '上传校验失败' : '未扫描'}，禁止用于下载或交付。
                </span>
              </div>
            )}

            <div className="ui-file-kv">
              <Field label="文件 ID" value={detail.id} mono />
              <Field label="文件用途" value={purposeLabel(detail.purpose)} />
              <Field label="文件大小" value={formatBytes(detail.size_bytes)} />
              <Field label="Content-Type" value={detail.content_type} mono />
              <Field label="SHA-256" value={placeholder(detail.sha256)} mono />
              <Field label="upload_attempt" value={String(detail.upload_attempt)} />
              <Field label="scan_engine_version" value={placeholder(detail.scan_engine_version)} />
              <Field
                label="scan_signature_version"
                value={placeholder(detail.scan_signature_version)}
              />
              <Field label="scanned_at" value={formatTime(detail.scanned_at)} />
              <Field
                label="incoming_version_id"
                value={placeholder(detail.incoming_version_id)}
                mono
              />
              <Field label="final_object_key" value={detail.final_object_key ? '存在' : '不存在'} />
              <Field label="final_version_id" value={detail.final_version_id ? '存在' : '不存在'} />
              <Field label="final_sha256" value={placeholder(detail.final_sha256)} mono />
              <Field
                label="final_size_bytes"
                value={
                  detail.final_size_bytes === null ? '—' : formatBytes(detail.final_size_bytes)
                }
              />
              <Field label="创建时间" value={formatTime(detail.created_at)} />
              <Field label="更新时间" value={formatTime(detail.updated_at)} />
            </div>

            <div className="ui-file-section">
              <div className="ui-file-section-title">scan_result_detail（服务端原文）</div>
              <pre className="ui-file-pre">
                {placeholder(detail.scan_result_detail, '无扫描详情')}
              </pre>
            </div>

            <div className="ui-file-section">
              <div className="ui-file-section-title">所属商品（只读）</div>
              {linked === null ? (
                <div className="ui-notice amber">
                  <IconAlert size={15} /> <span>{ASSOC_UNAVAILABLE_TEXT}</span>
                </div>
              ) : linked.length === 0 ? (
                <p className="muted">{ASSOC_NONE_TEXT}</p>
              ) : (
                <div className="ui-file-linked">
                  {linked.map((p) => (
                    <div className="ui-file-linked-row" key={p.id}>
                      <IconPackage size={14} />
                      <span className="ui-cell-main">{p.name}</span>
                      <StatusBadge s={p.status} human />
                      {p.archived && (
                        <span className="ui-badge tone-gray">
                          <IconArchive size={12} /> 已归档
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ui-file-actions">
              {isDownloadCandidate(detail, assoc.state === 'ready' ? assoc.products : []) ? (
                <button
                  className="btn btn-primary btn-sm"
                  disabled={downloading}
                  onClick={() => void download(detail)}
                >
                  <IconExternal size={14} /> {downloading ? '获取中…' : '安全下载'}
                </button>
              ) : (
                <span className="ui-badge tone-gray">
                  <IconLock size={12} /> 当前不可下载
                </span>
              )}
              {isRescanAllowed(detail) && (
                <button
                  className="btn btn-outline btn-sm"
                  disabled={rescanning}
                  onClick={() => requestRescan(detail)}
                >
                  <IconAlert size={14} /> {rescanning ? '扫描中…' : '重新扫描'}
                </button>
              )}
            </div>

            {confirmRescan && (
              <div className="ui-notice amber" style={{ marginTop: 12 }}>
                <IconAlert size={15} />
                <div style={{ flex: 1 }}>
                  <div>确认重新扫描？文件将重新进入扫描流程，期间请勿关闭页面。</div>
                  <div className="ui-file-actions" style={{ marginTop: 8 }}>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => void doRescan(detail)}
                    >
                      确认重新扫描
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirmRescan(false)}
                    >
                      取消
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="muted">无法加载文件详情。</p>
        )}
      </Modal>

      <Toast msg={toast} />
    </MerchantShell>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="ui-file-kv-item">
      <span className="ui-file-k">{label}</span>
      <span className={`ui-file-v${mono ? ' mono' : ''}`}>{value}</span>
    </div>
  );
}
