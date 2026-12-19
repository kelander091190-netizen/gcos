'use client';

import Link from 'next/link';
import { AsyncError } from '../components/async-state';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="app-state-page">
      <h1>页面加载失败</h1>
      <AsyncError
        message={error.message || '发生未知错误，请稍后重试。'}
        onRetry={reset}
        secondary={
          <Link href="/" className="btn btn-ghost btn-sm">
            返回首页
          </Link>
        }
      />
    </main>
  );
}
