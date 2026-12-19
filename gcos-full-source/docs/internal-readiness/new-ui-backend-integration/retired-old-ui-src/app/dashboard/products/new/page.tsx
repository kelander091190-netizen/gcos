'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { me, getMyStore, logout, isOk, type Identity } from '../../../../lib/auth-api';
import { MerchantShell } from '../../../../components/merchant-shell';
import { ProductForm } from '../../../../components/product-form';

export default function NewProductPage() {
  const router = useRouter();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/products/new');
        return;
      }
      setIdentity(who.data);
      const store = await getMyStore();
      if (!active) return;
      if (!isOk(store) || !store.data) {
        setChecked(true);
        return;
      }
      setStoreId(store.data.id);
      setChecked(true);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  return (
    <MerchantShell email={identity?.email ?? ''} onLogout={signOut}>
      {!checked ? (
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      ) : !storeId ? (
        <div className="empty">
          <h3>请先创建店铺</h3>
          <p className="muted">商品必须归属于店铺。请先在店铺设置中创建店铺。</p>
          <a href="/dashboard/store" className="btn btn-primary">
            前往店铺设置
          </a>
        </div>
      ) : (
        <ProductForm storeId={storeId} />
      )}
    </MerchantShell>
  );
}
