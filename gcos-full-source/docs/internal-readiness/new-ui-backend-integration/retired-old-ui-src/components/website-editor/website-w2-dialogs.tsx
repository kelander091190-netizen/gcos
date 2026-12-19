'use client';

/**
 * W2 editor dialogs. Every action calls the real W2 backend; no static/fake
 * buttons. Page management, SEO/social/theme settings and template import/
 * export all reflect server state through their callbacks.
 */
import { useEffect, useState } from 'react';
import { isOk } from '../../lib/auth-api';
import {
  createPage,
  deletePage,
  exportTemplate,
  getSettings,
  importTemplate,
  listPages,
  listThemePresets,
  renamePage,
  reorderPages,
  setHomePage,
  updateSettings,
  type SiteSettings,
  type SiteTemplate,
  type ThemePreset,
  type ThemeTokens,
  type WebsitePageView,
} from '../../lib/website-api';
import { THEME_PRESETS } from '../../lib/website-theme';
import { Modal } from '../merchant-ui';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function errMessage(error: { message: string } | undefined, fallback: string): string {
  return error?.message ?? fallback;
}

/* --------------------------- Page manager ------------------------------ */

export function PageManagerDialog({
  open,
  websiteId,
  pages,
  onClose,
  onChanged,
}: {
  open: boolean;
  websiteId: string;
  pages: WebsitePageView[];
  onClose: () => void;
  onChanged: (pages: WebsitePageView[], nextActiveId?: string) => void;
}) {
  const [items, setItems] = useState<WebsitePageView[]>(pages);
  const [newSlug, setNewSlug] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (open) {
      setItems(pages);
      setError('');
      setMessage('');
    }
  }, [open, pages]);

  async function refresh(nextActiveId?: string) {
    const res = await listPages(websiteId);
    if (isOk(res)) {
      setItems(res.data);
      onChanged(res.data, nextActiveId);
      return res.data;
    }
    setError(errMessage(res.error, '加载页面失败'));
    return null;
  }

  async function run(action: () => Promise<unknown>, okMsg: string, nextActiveId?: string) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      await refresh(nextActiveId);
      setMessage(okMsg);
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  async function addPage() {
    if (!SLUG_RE.test(newSlug)) {
      setError('slug 只能包含小写字母、数字和连字符（1-40 位）');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    const res = await createPage(websiteId, { slug: newSlug, title: newTitle || undefined });
    if (!isOk(res)) {
      setError(errMessage(res.error, '创建页面失败'));
      setBusy(false);
      return;
    }
    setNewSlug('');
    setNewTitle('');
    const loaded = await listPages(websiteId);
    if (isOk(loaded)) {
      setItems(loaded.data);
      onChanged(loaded.data, res.data.id);
      setMessage('页面已创建');
    }
    setBusy(false);
  }

  async function saveRename(pageId: string) {
    await run(async () => {
      const res = await renamePage(pageId, { title: editTitle });
      if (!isOk(res)) throw new Error(errMessage(res.error, '重命名失败'));
      setEditingId(null);
    }, '页面已重命名');
  }

  async function remove(page: WebsitePageView) {
    if (!window.confirm(`确认删除页面「${page.title ?? page.slug}」？发布后不可撤销。`)) return;
    const next = items.filter((p) => p.id !== page.id)[0];
    await run(
      async () => {
        const res = await deletePage(page.id);
        if (!isOk(res)) throw new Error(errMessage(res.error, '删除失败'));
      },
      '页面已删除',
      next?.id,
    );
  }

  async function move(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= items.length) return;
    const ids = items.map((p) => p.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    await run(async () => {
      const res = await reorderPages(websiteId, ids);
      if (!isOk(res)) throw new Error(errMessage(res.error, '排序失败'));
    }, '页面顺序已保存');
  }

  async function makeHome(page: WebsitePageView) {
    await run(async () => {
      const res = await setHomePage(page.id);
      if (!isOk(res)) throw new Error(errMessage(res.error, '设置首页失败'));
    }, '首页已更新');
  }

  return (
    <Modal open={open} onClose={onClose} title="页面管理">
      <p className="subtle">
        首页受保护：不能删除。至少保留一个页面。排序与首页设置会立即保存到后端。
      </p>
      {error && <div className="alert alert-red">{error}</div>}
      {message && <div className="alert alert-green">{message}</div>}
      <div className="wb-field">
        <label>新增页面</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            placeholder="slug（如 about）"
            value={newSlug}
            onChange={(e) => setNewSlug(e.target.value.toLowerCase())}
          />
          <input
            className="input"
            placeholder="标题"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
          />
          <button className="btn btn-sm" disabled={busy} onClick={() => void addPage()}>
            添加
          </button>
        </div>
      </div>
      <div className="wb-page-list">
        {items.map((p, i) => (
          <div className="wb-page-row" key={p.id}>
            <span className="wb-page-order">
              <button
                className="btn btn-icon btn-sm"
                disabled={busy || i === 0}
                onClick={() => void move(i, -1)}
                title="上移"
              >
                ↑
              </button>
              <button
                className="btn btn-icon btn-sm"
                disabled={busy || i === items.length - 1}
                onClick={() => void move(i, 1)}
                title="下移"
              >
                ↓
              </button>
            </span>
            {editingId === p.id ? (
              <input
                className="input"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            ) : (
              <span className="wb-page-name">
                <strong>{p.title ?? p.slug}</strong>
                <small className="subtle">/w/{p.slug}</small>
              </span>
            )}
            <span className="wb-page-actions">
              {p.is_home ? (
                <span className="wb-home-badge">首页</span>
              ) : (
                <button
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => void makeHome(p)}
                >
                  设为首页
                </button>
              )}
              {editingId === p.id ? (
                <button
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => void saveRename(p.id)}
                >
                  保存
                </button>
              ) : (
                <button
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => {
                    setEditingId(p.id);
                    setEditTitle(p.title ?? p.slug);
                  }}
                >
                  重命名
                </button>
              )}
              <button
                className="btn btn-ghost btn-sm"
                disabled={busy || p.is_home}
                onClick={() => void remove(p)}
              >
                删除
              </button>
            </span>
          </div>
        ))}
      </div>
    </Modal>
  );
}

/* --------------------------- Site settings ----------------------------- */

const SOCIAL_PLATFORMS = [
  'wechat',
  'x',
  'facebook',
  'instagram',
  'youtube',
  'linkedin',
  'tiktok',
  'website',
];

export function SiteSettingsDialog({
  open,
  websiteId,
  validFileIds,
  onClose,
  onApplyTheme,
  onSaved,
}: {
  open: boolean;
  websiteId: string;
  validFileIds: Set<string>;
  onClose: () => void;
  onApplyTheme: (theme: ThemeTokens) => void;
  onSaved: (settings: SiteSettings) => void;
}) {
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [presets, setPresets] = useState<ThemePreset[]>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!open) return;
    setBusy(true);
    setError('');
    void Promise.all([getSettings(websiteId), listThemePresets()]).then(([s, p]) => {
      if (isOk(s)) setSettings(s.data);
      else setError(errMessage(s.error, '加载设置失败'));
      if (isOk(p)) setPresets(p.data);
      setBusy(false);
    });
  }, [open, websiteId]);

  function patch(next: Partial<SiteSettings>) {
    setSettings((cur) => (cur ? { ...cur, ...next } : cur));
  }

  async function save() {
    if (!settings) return;
    const bad = settings.socialLinks.find((l) => !l.url.trim());
    if (bad) {
      setError('社交链接的 URL 不能为空');
      return;
    }
    setSaving(true);
    setError('');
    setMessage('');
    const res = await updateSettings(websiteId, {
      seoTitle: settings.seoTitle,
      seoDescription: settings.seoDescription,
      ogImage: settings.ogImage,
      favicon: settings.favicon,
      socialLinks: settings.socialLinks,
      themePreset: settings.themePreset,
    });
    if (!isOk(res)) {
      setError(errMessage(res.error, '保存设置失败'));
      setSaving(false);
      return;
    }
    setSettings(res.data);
    onSaved(res.data);
    // Applying a preset also persists theme tokens through the page draft API.
    const preset = THEME_PRESETS.find((p) => p.id === settings.themePreset);
    if (preset) onApplyTheme(preset.tokens);
    setSaving(false);
    setMessage('站点设置已保存；主题变更正在自动保存');
  }

  const files = [...validFileIds];

  return (
    <Modal open={open} onClose={onClose} title="站点设置">
      {busy && <p className="subtle">加载中…</p>}
      {error && <div className="alert alert-red">{error}</div>}
      {message && <div className="alert alert-green">{message}</div>}
      {settings && (
        <>
          <div className="wb-field">
            <label>SEO 标题</label>
            <input
              className="input"
              value={settings.seoTitle ?? ''}
              onChange={(e) => patch({ seoTitle: e.target.value || null })}
            />
          </div>
          <div className="wb-field">
            <label>SEO 描述</label>
            <textarea
              className="input"
              rows={3}
              value={settings.seoDescription ?? ''}
              onChange={(e) => patch({ seoDescription: e.target.value || null })}
            />
          </div>
          <div className="wb-field">
            <label>分享封面图（og:image）</label>
            <select
              className="input"
              value={settings.ogImage ?? ''}
              onChange={(e) => patch({ ogImage: e.target.value || null })}
            >
              <option value="">不使用</option>
              {files.map((id) => (
                <option key={id} value={id}>
                  {id.slice(0, 12)}…
                </option>
              ))}
            </select>
          </div>
          <div className="wb-field">
            <label>网站图标（favicon）</label>
            <select
              className="input"
              value={settings.favicon ?? ''}
              onChange={(e) => patch({ favicon: e.target.value || null })}
            >
              <option value="">不使用</option>
              {files.map((id) => (
                <option key={id} value={id}>
                  {id.slice(0, 12)}…
                </option>
              ))}
            </select>
          </div>
          <div className="wb-field">
            <label>主题预设</label>
            <select
              className="input"
              value={settings.themePreset ?? ''}
              onChange={(e) => patch({ themePreset: e.target.value || null })}
            >
              <option value="">自定义</option>
              {(presets.length
                ? presets
                : THEME_PRESETS.map((p) => ({ id: p.id, label: p.label }))
              ).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <small className="wb-hint">选择预设后点击保存，主题色板会写入草稿并自动保存。</small>
          </div>
          <div className="wb-field">
            <label>社交链接</label>
            {settings.socialLinks.map((link, i) => (
              <div className="wb-page-row" key={`${link.platform}-${i}`}>
                <select
                  className="input"
                  value={link.platform}
                  onChange={(e) => {
                    const socialLinks = [...settings.socialLinks];
                    socialLinks[i] = { ...link, platform: e.target.value };
                    patch({ socialLinks });
                  }}
                >
                  {SOCIAL_PLATFORMS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <input
                  className="input"
                  placeholder="https://…"
                  value={link.url}
                  onChange={(e) => {
                    const socialLinks = [...settings.socialLinks];
                    socialLinks[i] = { ...link, url: e.target.value };
                    patch({ socialLinks });
                  }}
                />
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    patch({ socialLinks: settings.socialLinks.filter((_, j) => j !== i) })
                  }
                >
                  移除
                </button>
              </div>
            ))}
            <button
              className="btn btn-ghost btn-sm"
              onClick={() =>
                patch({ socialLinks: [...settings.socialLinks, { platform: 'website', url: '' }] })
              }
            >
              + 添加社交链接
            </button>
          </div>
          <button className="btn" disabled={saving} onClick={() => void save()}>
            {saving ? '保存中…' : '保存站点设置'}
          </button>
        </>
      )}
    </Modal>
  );
}

/* ----------------------------- Templates ------------------------------- */

const STARTER_TEMPLATES: SiteTemplate[] = [
  {
    version: 1,
    name: '品牌展示',
    theme: {
      brand: '#8b6cff',
      bg: '#ffffff',
      fg: '#171821',
      muted: '#5e6272',
      radius: '10px',
      font: 'system',
      accent: '#5b8cff',
    },
    settings: {
      seoTitle: null,
      seoDescription: null,
      ogImage: null,
      favicon: null,
      socialLinks: [],
      themePreset: 'violet',
      pageOrder: null,
    },
    pages: [
      {
        slug: 'home',
        title: '首页',
        isHome: true,
        blocks: [
          { type: 'header', v: 1, props: { text: '品牌名称' } },
          {
            type: 'hero',
            v: 1,
            props: { title: '欢迎来到我们的品牌', subtitle: '专业服务，值得信赖' },
          },
          { type: 'text', v: 1, props: { text: '在这里介绍你的品牌故事与核心价值。' } },
          { type: 'footer', v: 1, props: { text: '© 2026 品牌' } },
        ],
      },
      {
        slug: 'about',
        title: '关于我们',
        isHome: false,
        blocks: [{ type: 'text', v: 1, props: { text: '关于我们的介绍。' } }],
      },
    ],
  },
  {
    version: 1,
    name: '服务落地页',
    theme: {
      brand: '#0f9d76',
      bg: '#f6fbf8',
      fg: '#10231b',
      muted: '#4b6b5c',
      radius: '14px',
      font: 'system',
      accent: '#65a30d',
    },
    settings: {
      seoTitle: null,
      seoDescription: null,
      ogImage: null,
      favicon: null,
      socialLinks: [],
      themePreset: 'forest',
      pageOrder: null,
    },
    pages: [
      {
        slug: 'home',
        title: '首页',
        isHome: true,
        blocks: [
          { type: 'announcement', v: 1, props: { text: '限时优惠，欢迎咨询' } },
          { type: 'hero', v: 1, props: { title: '专业服务', subtitle: '为你的业务增长赋能' } },
          { type: 'service_list', v: 1, props: { productIds: [] } },
          { type: 'contact', v: 1, props: { email: 'hello@example.com' } },
        ],
      },
    ],
  },
];

export function TemplateDialog({
  open,
  websiteId,
  onClose,
  onImported,
}: {
  open: boolean;
  websiteId: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (open) {
      setError('');
      setMessage('');
    }
  }, [open]);

  async function doExport() {
    setBusy(true);
    setError('');
    const res = await exportTemplate(websiteId);
    if (!isOk(res)) {
      setError(errMessage(res.error, '导出失败'));
      setBusy(false);
      return;
    }
    const json = JSON.stringify(res.data, null, 2);
    setText(json);
    setMessage('已导出当前草稿、主题与站点设置');
    setBusy(false);
  }

  function download() {
    if (!text) return;
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gcos-website-template.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function applyImport(template: SiteTemplate) {
    setBusy(true);
    setError('');
    setMessage('');
    const res = await importTemplate(websiteId, template);
    if (!isOk(res)) {
      setError(errMessage(res.error, '导入失败'));
    } else {
      setMessage(`模板「${res.data.name}」已应用`);
      onImported();
    }
    setBusy(false);
  }

  async function doImport() {
    let parsed: SiteTemplate;
    try {
      parsed = JSON.parse(text) as SiteTemplate;
    } catch {
      setError('JSON 格式无效');
      return;
    }
    await applyImport(parsed);
  }

  return (
    <Modal open={open} onClose={onClose} title="模板市场与导入导出">
      <p className="subtle">
        模板只操作现有草稿、主题与站点设置；导入前服务端会校验结构并拒绝跨租户引用。
      </p>
      {error && <div className="alert alert-red">{error}</div>}
      {message && <div className="alert alert-green">{message}</div>}
      <div className="wb-field">
        <label>模板预设</label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {STARTER_TEMPLATES.map((t) => (
            <button
              key={t.name}
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => void applyImport(t)}
            >
              应用「{t.name}」
            </button>
          ))}
        </div>
      </div>
      <div className="wb-field">
        <label>模板 JSON（导出结果 / 待导入内容）</label>
        <textarea
          className="input"
          rows={10}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='{"version":1,...}'
        />
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void doExport()}>
          导出当前网站
        </button>
        <button className="btn btn-ghost btn-sm" disabled={busy || !text} onClick={download}>
          下载 JSON
        </button>
        <button className="btn" disabled={busy || !text} onClick={() => void doImport()}>
          导入模板
        </button>
      </div>
    </Modal>
  );
}
