'use client';

import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import {
  me,
  getProduct,
  getDownloadUrl,
  logout,
  isOk,
  scanLabel,
  listFiles,
  type Identity,
  type ProductView,
  type FileView,
} from '../../../../lib/auth-api';
import { MerchantShell } from '../../../../components/merchant-shell';
import { IconEdit, IconExternal, IconPackage } from '../../../../components/icons';

export default function ProductDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [product, setProduct] = useState<ProductView | null>(null);
  const [files, setFiles] = useState<Record<string, FileView>>({});
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/products');
        return;
      }
      setIdentity(who.data);
      const r = await getProduct(params.id);
      if (!active) return;
      if (!isOk(r)) {
        setError(r.error.message);
        return;
      }
      setProduct(r.data);
      const fr = await listFiles();
      if (!active) return;
      if (isOk(fr)) setFiles(Object.fromEntries(fr.data.map((f) => [f.id, f])));
    })();
    return () => {
      active = false;
    };
  }, [router, params.id]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  async function download(fileId: string) {
    setError('');
    const r = await getDownloadUrl(fileId);
    if (isOk(r)) window.open(r.data.download_url, '_blank', 'noopener');
    else setError(r.error.message);
  }

  return (
    <MerchantShell email={identity?.email ?? ''} onLogout={signOut}>
      <div className="page-header">
        <h1>商品详情</h1>
        <p className="muted">查看商品资料与关联文件（仅本租户可见）。</p>
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      {!product ? (
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      ) : (
        <>
          <div className="actions" style={{ marginBottom: '1rem' }}>
            <Link href={`/dashboard/products/${product.id}/edit`} className="btn btn-primary">
              <IconEdit size={15} /> 编辑商品
            </Link>
            <Link href="/dashboard/products" className="btn btn-outline">
              返回列表
            </Link>
          </div>
          <div className="card">
            <div className="card-head">
              <h2>
                <IconPackage size={18} /> {product.name}
              </h2>
              <span className="badge badge-brand">{product.status}</span>
            </div>
            <dl className="kv">
              <div>
                <dt>商品 ID</dt>
                <dd>
                  <code>{product.id}</code>
                </dd>
              </div>
              <div>
                <dt>所属店铺 ID</dt>
                <dd>
                  <code>{product.store_id}</code>
                </dd>
              </div>
              <div>
                <dt>分类</dt>
                <dd>{product.category || '—'}</dd>
              </div>
              <div>
                <dt>类型</dt>
                <dd>{product.type === 'digital' ? '数字商品' : '实体商品'}</dd>
              </div>
              <div>
                <dt>价格</dt>
                <dd>
                  <strong>
                    {product.pricing_currency} {(product.amount_minor / 100).toFixed(2)}
                  </strong>
                  （{product.amount_minor} 最小单位）
                </dd>
              </div>
              <div>
                <dt>描述</dt>
                <dd>{product.description || '—'}</dd>
              </div>
              <div>
                <dt>创建时间</dt>
                <dd>{new Date(product.created_at).toLocaleString()}</dd>
              </div>
            </dl>
          </div>
          <div className="card" style={{ marginTop: '1rem' }}>
            <div className="card-head">
              <h2>关联文件</h2>
            </div>
            <div className="form">
              {product.cover_file_id && (
                <div className="field">
                  <label>封面文件</label>
                  {files[product.cover_file_id] &&
                  scanLabel(files[product.cover_file_id]).tone === 'ok' ? (
                    <button
                      className="btn btn-outline btn-sm"
                      onClick={() => void download(product.cover_file_id!)}
                    >
                      <IconExternal size={14} /> 下载封面（授权预签名）
                    </button>
                  ) : (
                    <span className="field-hint">
                      {files[product.cover_file_id]
                        ? scanLabel(files[product.cover_file_id]).text
                        : '扫描状态加载中…'}{' '}
                      · 不可下载
                    </span>
                  )}
                  <span className="field-hint">
                    <code>{product.cover_file_id}</code>
                  </span>
                </div>
              )}
              {product.digital_file_id && (
                <div className="field">
                  <label>数字交付文件</label>
                  {files[product.digital_file_id] &&
                  scanLabel(files[product.digital_file_id]).tone === 'ok' ? (
                    <button
                      className="btn btn-outline btn-sm"
                      onClick={() => void download(product.digital_file_id!)}
                    >
                      <IconExternal size={14} /> 下载交付文件（授权预签名）
                    </button>
                  ) : (
                    <span className="field-hint">
                      {files[product.digital_file_id]
                        ? scanLabel(files[product.digital_file_id]).text
                        : '扫描状态加载中…'}{' '}
                      · 不可下载
                    </span>
                  )}
                  <span className="field-hint">
                    <code>{product.digital_file_id}</code>
                  </span>
                </div>
              )}
              {!product.cover_file_id && !product.digital_file_id && (
                <p className="muted">该商品尚未关联文件。</p>
              )}
            </div>
          </div>
        </>
      )}
    </MerchantShell>
  );
}
