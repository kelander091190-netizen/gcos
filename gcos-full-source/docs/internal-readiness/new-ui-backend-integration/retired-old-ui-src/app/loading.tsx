import { AsyncLoading } from '../components/async-state';

export default function Loading() {
  return (
    <main className="app-state-page">
      <AsyncLoading label="页面加载中…" />
    </main>
  );
}
