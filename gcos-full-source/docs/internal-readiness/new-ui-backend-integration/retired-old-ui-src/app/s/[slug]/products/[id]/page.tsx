'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  getPublicProduct,
  isOk,
  formatMoney,
  type PublicProductView,
} from '../../../../../lib/order-api';
import {
  ensureBuyerCartSession,
  prepareBuyerCart,
  BuyerCartApiError,
} from '../../../../../lib/buyer-cart-api';
import { BuyerShell } from '../../../../../components/buyer-shell';
import { IconPackage } from '../../../../../components/icons';

export default function PublicProductPage() {
  const params = useParams<{ slug: string; id: string }>();
  const router = useRouter();
  const [product, setProduct] = useState<PublicProductView | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const r = await getPublicProduct(params.slug, params.id);
      if (!active) return;
      if (!isOk(r)) {
        setError(r.error.message);
        setLoading(false);
        return;
      }
      setProduct(r.data);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [params.slug, params.id]);

  async function addToCart() {
    if (!product) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAddError('请输入有效的邮箱地址');
      return;
    }
    setAdding(true);
    setAddError('');
    try {
      const part = (typeof navigator !== 'undefined' ? navigator.language : '').split('-')[1];
      const regionCode = part && /^[A-Za-z]{2}$/.test(part) ? part.toUpperCase() : 'CN';
      const session = await ensureBuyerCartSession(email);
      const prepared = await prepareBuyerCart({
        csrfToken: session.csrfToken,
        buyerEmail: email,
        storeSlug: params.slug,
        productId: product.id,
        idempotencyKey: `buyer-${globalThis.crypto.randomUUID()}`,
        regionCode,
      });
      router.push(`/cart/${prepared.cartId}`);
    } catch (cause) {
      setAddError(
        cause instanceof BuyerCartApiError && cause.requestId
          ? `${cause.message}（request_id: ${cause.requestId}）`
          : cause instanceof Error
            ? cause.message
            : '加入购物车失败，请重试',
      );
    } finally {
      setAdding(false);
    }
  }

  return (
    <BuyerShell subtitle="商品详情">
      <Link href={`/s/${params.slug}`} className="back-link">
        ← 返回店铺
      </Link>
      {loading ? (
        <p className="loading">
          <span className="spinner" /> 商品加载中…
        </p>
      ) : error ? (
        <div className="alert alert-error">{error}</div>
      ) : product ? (
        <div className="product-detail">
          <div
            className="product-detail-thumb"
            aria-label="商品暂无封面"
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}
          >
            <IconPackage size={56} />
            <span className="subtle">商品暂无封面图</span>
          </div>
          <div className="product-detail-info">
            {product.category && <span className="badge badge-brand">{product.category}</span>}
            <h1>{product.name}</h1>
            <p className="muted">{product.description || '暂无商品描述。'}</p>
            <div className="price-lg">
              {formatMoney(product.amount_minor, product.pricing_currency)}
            </div>
            {product.has_digital_file ? (
              <>
                <Link
                  href={`/checkout/${params.slug}/${product.id}`}
                  className="btn btn-primary btn-lg"
                >
                  立即购买
                </Link>
                <div className="field" style={{ marginTop: 12 }}>
                  <label>
                    接收交付的邮箱
                    <input
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="buyer@example.com"
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-outline btn-lg"
                    onClick={() => void addToCart()}
                    disabled={adding}
                  >
                    {adding ? '加入购物车中…' : '加入购物车并管理'}
                  </button>
                  <span className="field-hint">当前单笔结算仅支持一件数字商品。</span>
                  {addError && <div className="alert alert-error">{addError}</div>}
                </div>
              </>
            ) : (
              <button className="btn btn-primary btn-lg" disabled>
                暂不可购买
              </button>
            )}
            <p className="subtle">支付为开发/测试环境的模拟支付，不发生真实扣款。</p>
          </div>
        </div>
      ) : null}
    </BuyerShell>
  );
}
