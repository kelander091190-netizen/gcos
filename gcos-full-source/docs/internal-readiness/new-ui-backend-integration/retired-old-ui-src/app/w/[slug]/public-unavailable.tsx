/** Calm, uniform public failure state. Never shows API/SQL/internal details. */
export function PublicUnavailable({ label = '网站暂不可用' }: { label?: string }) {
  return (
    <main className="public-site public-state">
      <div className="public-state-card">
        <div className="public-state-mark">◎</div>
        <h1>{label}</h1>
        <p>该网站尚未发布或已下线。请稍后再访。</p>
      </div>
    </main>
  );
}
