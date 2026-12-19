'use client';

import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import {
  me,
  getProduct,
  logout,
  isOk,
  type Identity,
  type ProductView,
} from '../../../../../lib/auth-api';
import { MerchantShell } from '../../../../../components/merchant-shell';
import { ProductForm } from '../../../../../components/product-form';

export default function EditProductPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [product, setProduct] = useState<ProductView | null>(null);
  const [checked, setChecked] = useState(false);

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
        router.replace('/dashboard/products');
        return;
      }
      setProduct(r.data);
      setChecked(true);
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

  return (
    <MerchantShell email={identity?.email ?? ''} onLogout={signOut}>
      {!checked || !product ? (
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      ) : (
        <ProductForm storeId={product.store_id} initial={product} />
      )}
    </MerchantShell>
  );
}
