'use client';

/**
 * W1-B editor container. Loads real data (website/page/products/files), wires
 * the three-column layout, autosave engine, real renderer preview, publish flow.
 * All business writes go through the W1-A APIs; no direct DB, no tenant input.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { MerchantShell } from '../merchant-shell';
import {
  me,
  logout,
  isOk,
  listProducts,
  listFiles,
  getDownloadUrl,
  type Identity,
  type ProductView,
} from '../../lib/auth-api';
import {
  getWebsite,
  createWebsite,
  listPages,
  getPublish,
  publishWebsite,
  unpublishWebsite,
  type WebsiteView,
  type WebsitePageView,
  type WebsitePublishView,
  type PublishResultView,
} from '../../lib/website-api';
import { useEditor } from './use-editor';
import { BlockLibrary } from './block-library';
import { PropertiesPanel } from './properties-panel';
import { BlockNodeRenderer, type RenderContext } from './block-renderer';
import { CanvasDropZone } from './canvas-drop-zone';
import { themeToCssVars } from '../../lib/website-theme';
import { EditorToolbar, type Device } from './editor-toolbar';
import { PreviewModal } from './preview-modal';
import { PublishDialog, type PublishCheck } from './publish-dialog';
import { VersionHistoryDialog } from './version-history-dialog';
import { PageManagerDialog, SiteSettingsDialog, TemplateDialog } from './website-w2-dialogs';
import { Modal } from '../merchant-ui';
import { AsyncLoading } from '../async-state';

type Stage = 'loading' | 'setup' | 'ready';

export function WebsiteEditor() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>('loading');
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [site, setSite] = useState<WebsiteView | null>(null);
  const [page, setPage] = useState<WebsitePageView | null>(null);
  const [pages, setPages] = useState<WebsitePageView[]>([]);
  const [publish, setPublish] = useState<WebsitePublishView | null>(null);
  const [products, setProducts] = useState<ProductView[]>([]);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [validFileIds, setValidFileIds] = useState<Set<string>>(new Set());
  const [device, setDevice] = useState<Device>('desktop');
  const [preview, setPreview] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishResult, setPublishResult] = useState<PublishResultView | null>(null);
  const [backendWarnings, setBackendWarnings] = useState<string[]>([]);
  const [unpublishOpen, setUnpublishOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [setupName, setSetupName] = useState('');
  const [setupSlug, setSetupSlug] = useState('');
  const [setupError, setSetupError] = useState('');
  const [loadError, setLoadError] = useState('');

  const editor = useEditor(page);

  const loadData = useCallback(async () => {
    setStage('loading');
    setLoadError('');
    const who = await me();
    if (!isOk(who)) {
      router.replace('/login?next=/dashboard/website');
      return;
    }
    setIdentity(who.data);
    const w = await getWebsite();
    if (!isOk(w)) {
      setLoadError(w.error.message);
      setStage('setup');
      return;
    }
    if (!w.data) {
      setStage('setup');
      return;
    }
    setSite(w.data);
    const [pages, pub, pr, files] = await Promise.all([
      listPages(w.data.id),
      getPublish(w.data.id),
      listProducts(),
      listFiles(),
    ]);
    if (!isOk(pages) || pages.data.length === 0) {
      setLoadError('网站尚无页面');
      setStage('setup');
      return;
    }
    setPages(pages.data);
    setPage(pages.data[0]);
    if (isOk(pub)) setPublish(pub.data);
    if (isOk(pr)) setProducts(pr.data);
    if (isOk(files)) {
      const usable = files.data.filter(
        (f) =>
          f.status === 'available' &&
          f.scan_status === 'clean' &&
          f.content_type.startsWith('image/'),
      );
      setValidFileIds(new Set(usable.map((f) => f.id)));
      const entries = await Promise.all(
        usable.map(async (f) => {
          const u = await getDownloadUrl(f.id);
          return [f.id, isOk(u) ? u.data.download_url : ''] as const;
        }),
      );
      setImageUrls(Object.fromEntries(entries.filter(([, v]) => v)));
    }
    setStage('ready');
  }, [router]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const productMap = useMemo(() => {
    const m = new Map<
      string,
      {
        id: string;
        name: string;
        amount_minor: number;
        pricing_currency: string;
        status: string;
        cover_file_id: string | null;
      }
    >();
    for (const p of products) {
      m.set(p.id, {
        id: p.id,
        name: p.name,
        amount_minor: p.amount_minor,
        pricing_currency: p.pricing_currency,
        status: p.status,
        cover_file_id: p.cover_file_id,
      });
    }
    return m;
  }, [products]);

  const renderCtx: RenderContext = useMemo(
    () => ({
      products: productMap,
      imageUrl: (id) => {
        const url = imageUrls[id];
        // Only return authorized temporary URLs; never a raw object key.
        return url && (url.startsWith('http://') || url.startsWith('https://')) ? url : undefined;
      },
      fileValid: (id) => validFileIds.has(id),
    }),
    [productMap, imageUrls, validFileIds],
  );

  async function createSite() {
    setSetupError('');
    if (!setupName.trim() || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(setupSlug)) {
      setSetupError('请填写网站名称，slug 只能包含小写字母、数字和连字符（3-40 位）');
      return;
    }
    const res = await createWebsite({
      name: setupName.trim(),
      slug: setupSlug.trim(),
      pageSlug: 'home',
      pageTitle: '首页',
    });
    if (!isOk(res)) {
      setSetupError(res.error.message);
      return;
    }
    void loadData();
  }

  // Publish pre-check: blockers vs warnings (client-side from real data; backend re-checks).
  const publishCheck: PublishCheck = useMemo(() => {
    const blockers: string[] = [];
    const warnings: string[] = [];
    if (!page) blockers.push('缺少有效首页');
    if (editor.blocks.length === 0) blockers.push('页面还没有任何内容区块');
    if (!editor.blocks.some((b) => b.type === 'header' || b.type === 'hero')) {
      warnings.push('页面缺少页头或主视觉，访客可能看不到品牌信息');
    }
    // Invalid product references (real data check).
    const badProducts = new Set<string>();
    const collectProducts = (ids: unknown) => {
      if (Array.isArray(ids))
        ids.forEach((id) => {
          if (typeof id === 'string' && !productMap.has(id)) badProducts.add(id);
        });
      else if (typeof ids === 'string' && ids && !productMap.has(ids)) badProducts.add(ids);
    };
    editor.blocks.forEach((b) => {
      collectProducts(b.props?.productId);
      collectProducts(b.props?.productIds);
    });
    badProducts.forEach((id) => warnings.push(`商品引用无效：${id.slice(0, 12)}…（发布后将跳过）`));
    // Invalid file references.
    const badFiles = new Set<string>();
    const collectFiles = (v: unknown) => {
      if (Array.isArray(v))
        v.forEach((id) => {
          if (typeof id === 'string' && !validFileIds.has(id)) badFiles.add(id);
        });
      else if (typeof v === 'string' && v && !validFileIds.has(v)) badFiles.add(v);
    };
    editor.blocks.forEach((b) => {
      ['fileId', 'fileIds', 'brandFileId', 'imageFileId'].forEach((k) =>
        collectFiles(b.props?.[k]),
      );
    });
    badFiles.forEach((id) => warnings.push(`图片引用失效：${id.slice(0, 12)}…（发布后将跳过）`));
    backendWarnings.forEach((w) => {
      if (!warnings.includes(w)) warnings.push(w);
    });
    return { blockers, warnings };
  }, [page, editor.blocks, productMap, validFileIds, backendWarnings]);

  async function doPublish() {
    if (!site) return;
    setPublishing(true);
    setBackendWarnings([]);
    const res = await publishWebsite(site.id, `W1-B 发布 ${new Date().toISOString().slice(0, 16)}`);
    setPublishing(false);
    if (!isOk(res)) {
      setBackendWarnings([res.error.message]);
      return;
    }
    setPublishResult(res.data);
    if (res.data.warnings.length) setBackendWarnings(res.data.warnings);
    const pub = await getPublish(site.id);
    if (isOk(pub)) setPublish(pub.data);
  }

  async function doUnpublish() {
    if (!site) return;
    const res = await unpublishWebsite(site.id);
    if (isOk(res)) setPublish(res.data);
    setUnpublishOpen(false);
  }

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  const deviceWidth: Record<Device, string> = { desktop: '100%', tablet: '768px', mobile: '390px' };

  /** P18-C: keyboard equivalent of dragging a selected block into a drop slot. */
  function keyboardDrop(index: number) {
    const id = editor.selectedIds[0];
    if (!id) return;
    const from = editor.blocks.findIndex((b) => b.id === id);
    if (from < 0) return;
    const to = from < index ? index - 1 : index;
    editor.moveBlockToIndex(from, to);
  }

  /** P18-B/C: one keyboard map for multi-select, grouping, nudge and deletion. */
  function handleCanvasKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const key = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    const bp = device;
    if (mod && key === 'a') {
      e.preventDefault();
      editor.selectAllTopLevel();
      return;
    }
    if (mod && key === 'g') {
      e.preventDefault();
      if (e.shiftKey) editor.ungroupSelection();
      else editor.groupSelection();
      return;
    }
    if (mod && key === 'd') {
      e.preventDefault();
      editor.duplicateSelected();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      editor.deleteSelected();
      return;
    }
    if (e.key === 'Escape') {
      editor.clearSelection();
      return;
    }
    if (e.altKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      const dx = e.key === 'ArrowLeft' ? -5 : e.key === 'ArrowRight' ? 5 : 0;
      const dy = e.key === 'ArrowUp' ? -5 : e.key === 'ArrowDown' ? 5 : 0;
      editor.nudgeSelected(bp, dx, dy);
    }
  }

  if (stage === 'loading') {
    return (
      <MerchantShell email={identity?.email ?? ''} role={identity?.role} onLogout={signOut}>
        <AsyncLoading label="加载编辑器…" />
      </MerchantShell>
    );
  }

  if (stage === 'setup') {
    return (
      <MerchantShell email={identity?.email ?? ''} role={identity?.role} onLogout={signOut}>
        <div className="ui-page-head">
          <div>
            <h1 className="ui-title"> Website Builder</h1>
            <p className="ui-subtitle">创建你的第一个网站，开始可视化搭建</p>
          </div>
          <Link href="/dashboard" className="btn btn-ghost btn-sm">
            ← 返回 Dashboard
          </Link>
        </div>
        {loadError && <div className="alert alert-amber">{loadError}</div>}
        <div className="wb-setup-card">
          <h2>创建网站</h2>
          <p className="subtle">一个商户拥有一个主网站。你可以随时修改名称与访问地址。</p>
          <div className="wb-field">
            <label>网站名称</label>
            <input
              className="input"
              value={setupName}
              onChange={(e) => setSetupName(e.target.value)}
              placeholder="例如：我的品牌官网"
            />
          </div>
          <div className="wb-field">
            <label>访问地址（slug）</label>
            <input
              className="input"
              value={setupSlug}
              onChange={(e) => setSetupSlug(e.target.value.toLowerCase())}
              placeholder="my-brand"
            />
            <small className="wb-hint">
              公开地址为 /w/{setupSlug || 'your-slug'}，发布成功后即可访问
            </small>
          </div>
          {setupError && <div className="alert alert-red">{setupError}</div>}
          <button className="btn" onClick={() => void createSite()}>
            创建并进入编辑器
          </button>
        </div>
      </MerchantShell>
    );
  }

  return (
    <div className="wb-editor">
      <EditorToolbar
        siteName={site?.name ?? '网站'}
        slug={site?.slug ?? ''}
        saveState={editor.saveState}
        device={device}
        onDevice={setDevice}
        onPreview={() => setPreview(true)}
        onPublish={() => {
          setPublishResult(null);
          setBackendWarnings([]);
          setPublishOpen(true);
        }}
        onUnpublish={() => setUnpublishOpen(true)}
        onVersionHistory={() => setVersionOpen(true)}
        onPages={() => setPagesOpen(true)}
        onSettings={() => setSettingsOpen(true)}
        onTemplates={() => setTemplatesOpen(true)}
        published={publish?.status === 'published'}
        undoDisabled={editor.undoDisabled}
        redoDisabled={editor.redoDisabled}
        onUndo={editor.undo}
        onRedo={editor.redo}
      />
      <div className="wb-columns">
        <BlockLibrary
          blocks={editor.blocks}
          selectedId={editor.selectedId}
          selectedIds={editor.selectedIds}
          onAdd={editor.addBlock}
          onAddTo={editor.addBlockToContainer}
          onSelect={editor.setSelectedId}
          onMove={editor.moveBlock}
          onReorder={editor.moveBlockToIndex}
          onDuplicate={editor.duplicateBlock}
          onDelete={editor.deleteBlock}
          hiddenIds={editor.hiddenIds}
          lockedIds={editor.lockedIds}
          expandedIds={editor.expandedIds}
          onToggleHidden={editor.toggleHidden}
          onToggleLocked={editor.toggleLocked}
          onToggleExpanded={editor.toggleExpanded}
        />
        <section className="wb-canvas">
          <div className="wb-canvas-bar">
            <span>
              草稿预览 · {device === 'desktop' ? '桌面' : device === 'tablet' ? '平板' : '手机'}
            </span>
            <span className="subtle">切换设备仅改变预览视口，不修改网站数据</span>
          </div>
          <div className="wb-canvas-scroll">
            <div className="wb-viewport" style={{ width: deviceWidth[device] }}>
              <div
                className="wb-canvas-site"
                style={themeToCssVars(editor.theme)}
                role="group"
                aria-label="网站画布，Tab 选择区块，Shift+Enter 多选，Ctrl+G 组合，Alt+方向键自由定位"
                tabIndex={0}
                onKeyDown={handleCanvasKeyDown}
                onClick={() => editor.setSelectedId('')}
              >
                {editor.blocks.length === 0 && (
                  <div className="wb-canvas-empty">
                    <div className="wb-canvas-empty-icon">＋</div>
                    <strong>这是一个空白页面</strong>
                    <span>从左侧区块库添加内容，开始搭建你的网站</span>
                  </div>
                )}
                <CanvasDropZone
                  blocks={editor.blocks}
                  onAdd={(type, index) => editor.addBlock(type, index)}
                  onReorder={editor.moveBlockToIndex}
                  onKeyboardDrop={keyboardDrop}
                >
                  {editor.blocks.map((b) => (
                    <div key={b.id ?? b.type}>
                      {BlockNodeRenderer(
                        b,
                        renderCtx,
                        editor.selectedId,
                        editor.setSelectedId,
                        editor.selectedIds,
                      )}
                    </div>
                  ))}
                </CanvasDropZone>
              </div>
            </div>
          </div>
          {editor.saveState === 'error' && (
            <div className="wb-save-error">
              <span>保存失败，本地修改已保留。</span>
              <button className="btn btn-sm" onClick={editor.retrySave}>
                重试保存
              </button>
            </div>
          )}
        </section>
        <PropertiesPanel
          block={editor.selected}
          theme={editor.theme}
          onChange={(props) => editor.selectedId && editor.updateProps(editor.selectedId, props)}
          onThemeChange={editor.updateTheme}
        />
      </div>

      {preview && (
        <PreviewModal
          blocks={editor.blocks}
          theme={editor.theme}
          ctx={renderCtx}
          onClose={() => setPreview(false)}
        />
      )}
      <PublishDialog
        open={publishOpen}
        slug={site?.slug ?? ''}
        check={publishCheck}
        hasUnsaved={
          editor.saveState === 'dirty' ||
          editor.saveState === 'error' ||
          editor.saveState === 'saving'
        }
        publishing={publishing}
        result={publishResult}
        onClose={() => setPublishOpen(false)}
        onConfirm={() => void doPublish()}
      />
      <VersionHistoryDialog
        open={versionOpen}
        websiteId={site?.id ?? ''}
        publish={publish}
        onClose={() => setVersionOpen(false)}
        onRolledBack={(next) => {
          setPublish(next);
          setPublishResult(null);
        }}
      />
      {site && (
        <>
          <PageManagerDialog
            open={pagesOpen}
            websiteId={site.id}
            pages={pages}
            onClose={() => setPagesOpen(false)}
            onChanged={(next, nextActiveId) => {
              setPages(next);
              const keep = nextActiveId
                ? next.find((p) => p.id === nextActiveId)
                : next.find((p) => p.id === page?.id);
              setPage(keep ?? next[0] ?? null);
            }}
          />
          <SiteSettingsDialog
            open={settingsOpen}
            websiteId={site.id}
            validFileIds={validFileIds}
            onClose={() => setSettingsOpen(false)}
            onApplyTheme={(theme) => editor.updateTheme(theme)}
            onSaved={() => undefined}
          />
          <TemplateDialog
            open={templatesOpen}
            websiteId={site.id}
            onClose={() => setTemplatesOpen(false)}
            onImported={() => void loadData()}
          />
        </>
      )}
      <Modal open={unpublishOpen} onClose={() => setUnpublishOpen(false)} title="确认取消发布">
        <p>
          取消发布后，公开索引将失效，访客将无法通过公开地址访问。历史版本会保留，可随时重新发布或回滚。
        </p>
        <div className="wb-modal-foot" style={{ padding: 0 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setUnpublishOpen(false)}>
            保留发布
          </button>
          <button className="btn btn-sm" onClick={() => void doUnpublish()}>
            确认取消发布
          </button>
        </div>
      </Modal>
    </div>
  );
}
