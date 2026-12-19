'use client';

import { AsyncError } from '../components/async-state';

/** Last-resort boundary: must render its own html/body document. */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="zh-Hans">
      <body>
        <main className="app-state-page">
          <h1>应用发生错误</h1>
          <AsyncError
            message={error.message || '发生未知错误，请稍后重试。'}
            onRetry={reset}
            retryLabel="重新加载"
          />
        </main>
      </body>
    </html>
  );
}
