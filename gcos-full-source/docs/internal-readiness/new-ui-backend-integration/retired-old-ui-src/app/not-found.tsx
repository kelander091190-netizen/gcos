import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="app-state-page">
      <h1>页面不存在</h1>
      <p className="muted">该地址没有对应的页面，或资源已被移除。</p>
      <Link href="/" className="btn btn-primary">
        返回首页
      </Link>
    </main>
  );
}
