'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  me,
  logout,
  isOk,
  getMyStore,
  createStore,
  updateStore,
  publishStore,
  pauseStore,
  resumeStore,
  type StoreView,
} from '../../../lib/auth-api';
import { MerchantShell } from '../../../components/merchant-shell';
import { Badge, Card, StatCard } from '../../../components/merchant-ui';
import { IconEye, IconCheck, IconAlert, IconStore } from '../../../components/icons';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED = new Set([
  'www',
  'api',
  'app',
  'admin',
  'dashboard',
  'login',
  'register',
  'logout',
  'settings',
  'help',
  'support',
  'docs',
  'static',
  'assets',
  'checkout',
  'cart',
  'order',
  'orders',
  'product',
  'products',
  'store',
  'stores',
  'merchant',
  'platform',
  'gcos',
  'mail',
  'ftp',
  'cdn',
  'status',
  'privacy',
  'terms',
  'legal',
  'about',
  'blog',
  'news',
]);

export default function StorePage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [store, setStore] = useState<StoreView | null>(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [logoRef, setLogoRef] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/store');
        return;
      }
      setEmail(who.data.email);
      const s = await getMyStore();
      if (!active) return;
      if (isOk(s)) {
        setStore(s.data);
        if (s.data) {
          setName(s.data.name);
          setSlug(s.data.slug);
          setDescription(s.data.description ?? '');
          setLogoRef(s.data.logo_ref ?? '');
          setIsPublic(s.data.is_public);
        }
      }
      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [router]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  function validate(): string | null {
    if (!name.trim()) return '请输入店铺名称';
    const s = slug.trim().toLowerCase();
    if (s.length < 3 || s.length > 40) return '识别码长度需为 3–40 个字符';
    if (!SLUG_RE.test(s)) return '识别码只能包含小写字母、数字和中间的连字符';
    if (RESERVED.has(s)) return '该识别码为系统保留，请更换';
    return null;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    const normalizedSlug = slug.trim().toLowerCase();
    setBusy(true);
    try {
      const payload = {
        name: name.trim(),
        slug: normalizedSlug,
        description: description.trim() || undefined,
        logoRef: logoRef.trim() || undefined,
        isPublic,
      };
      const res = store
        ? await updateStore(store.id, payload)
        : await createStore(payload as Parameters<typeof createStore>[0]);
      if (isOk(res)) {
        setStore(res.data);
        setNotice(store ? '店铺设置已保存' : '店铺已创建');
      } else {
        setError(res.error.message || '保存失败');
      }
    } catch {
      setError('无法连接服务，请稍后再试');
    } finally {
      setBusy(false);
    }
  }

  async function lifecycle(action: 'publish' | 'pause' | 'resume') {
    if (!store) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res =
        action === 'publish'
          ? await publishStore(store.id)
          : action === 'pause'
            ? await pauseStore(store.id)
            : await resumeStore(store.id);
      if (isOk(res)) {
        setStore(res.data);
        setIsPublic(res.data.is_public);
        setNotice(
          action === 'pause'
            ? '店铺已暂停公开访问'
            : action === 'resume'
              ? '店铺已恢复公开访问'
              : '店铺已发布',
        );
      } else {
        setError(res.error.message || '操作失败');
      }
    } catch {
      setError('无法连接服务，请稍后再试');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="auth-page">
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      </div>
    );
  }

  return (
    <MerchantShell email={email} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">店铺设置</h1>
          <p className="ui-subtitle">店铺名称 · Logo · 介绍 · 公开状态</p>
        </div>
        <div className="ui-head-actions">
          <Badge tone={store ? 'mint' : 'amber'} dot>
            {store ? '已创建' : '尚未创建'}
          </Badge>
          {store && !isPublic && (
            <button
              className="btn btn-sm btn-primary"
              type="button"
              disabled={busy}
              onClick={() => void lifecycle('publish')}
            >
              发布 / 恢复公开
            </button>
          )}
          {store && isPublic && (
            <button
              className="btn btn-sm btn-ghost"
              type="button"
              disabled={busy}
              onClick={() => void lifecycle('pause')}
            >
              暂停公开
            </button>
          )}
        </div>
      </div>

      {notice && (
        <p className="alert alert-success" role="status">
          <IconCheck size={16} /> {notice}
        </p>
      )}

      <div
        className="ui-stat-grid"
        style={{ gridTemplateColumns: 'repeat(2, 1fr)', marginBottom: 20 }}
      >
        <StatCard
          label="店铺状态"
          value={store ? '已创建' : '待创建'}
          sub={store ? `识别码 /${store.slug}` : '请填写并保存下方表单'}
          icon={<IconStore size={20} />}
          tone={store ? 'mint' : 'amber'}
        />
        <StatCard
          label="公开访问"
          value={isPublic ? '公开' : '私密'}
          sub={isPublic ? '买家可通过店铺页访问' : '仅当前租户可见'}
          icon={<IconEye size={20} />}
          tone={isPublic ? 'brand' : 'gray'}
        />
      </div>

      <div className="ui-card">
        <div className="ui-card-head">
          <h2>基本信息</h2>
          <span className="subtle">数据实时保存至 PostgreSQL</span>
        </div>
        <div className="ui-card-body">
          <form className="form" onSubmit={save} style={{ maxWidth: 'none' }}>
            <div className="field">
              <label htmlFor="name">店铺名称</label>
              <input
                id="name"
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="你的店铺显示名称"
              />
            </div>
            <div className="field">
              <label htmlFor="slug">店铺识别码（URL slug）</label>
              <input
                id="slug"
                type="text"
                required
                minLength={3}
                maxLength={40}
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
                placeholder="例如：starlight-studio"
              />
              <span className="field-hint">
                3–40 位小写字母、数字与连字符。系统保留词不可使用。
              </span>
            </div>
            <div className="field">
              <label htmlFor="description">店铺简介</label>
              <textarea
                id="description"
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="向买家介绍你的店铺与创作"
              />
            </div>
            <div className="field">
              <label htmlFor="logoRef">店铺 Logo 引用</label>
              <input
                id="logoRef"
                type="text"
                maxLength={500}
                value={logoRef}
                onChange={(e) => setLogoRef(e.target.value)}
                placeholder="https://… / s3://…"
              />
              <span className="field-hint">
                本批次保存引用字符串；私有对象存储上传在商品模块开放。
              </span>
            </div>
            <label style={{ flexDirection: 'row', alignItems: 'center', gap: '0.6rem' }}>
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                style={{ width: 'auto' }}
              />
              <span style={{ fontWeight: 500 }}>设为公开店铺</span>
            </label>
            {error && (
              <p className="alert alert-error" role="alert">
                <IconAlert size={16} /> {error}
              </p>
            )}
            <div>
              <button className="btn btn-primary" type="submit" disabled={busy}>
                {busy ? <span className="spinner" /> : null}
                {busy ? '保存中…' : store ? '保存更改' : '创建店铺'}
              </button>
            </div>
          </form>
        </div>
      </div>

      <Card
        title={
          <span>
            <IconEye size={17} style={{ verticalAlign: '-3px', marginRight: 6 }} /> 店铺预览
          </span>
        }
        extra={
          <Badge tone={isPublic ? 'mint' : 'amber'} dot>
            {isPublic ? '公开' : '私密'}
          </Badge>
        }
      >
        <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
          <span
            className="stat-icon"
            style={{ width: 56, height: 56, float: 'none', fontSize: '0.9rem', fontWeight: 700 }}
          >
            {(name || 'G').slice(0, 1).toUpperCase()}
          </span>
          <div>
            <h3>{name || '未命名店铺'}</h3>
            <p className="muted" style={{ margin: '0.15rem 0' }}>
              {description || '暂无店铺简介'}
            </p>
            <code>/{slug || 'your-slug'}</code>
          </div>
        </div>
        <p className="subtle" style={{ marginTop: '1rem' }}>
          公开地址：
          {isPublic ? (
            <a href={`/s/${slug}`} target="_blank" rel="noreferrer">
              /s/{slug}
            </a>
          ) : (
            '暂停中，买家无法访问'
          )}
        </p>
        <p className="subtle">发布前服务端会校验商户资料、店铺信息与已扫描通过的数字商品。</p>
      </Card>
    </MerchantShell>
  );
}
