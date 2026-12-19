import { AuditSearchPanel } from './AuditSearchPanel';

/**
 * SEC-005 — platform audit console.
 * Reads the unified audit API only; the previous static demo table is removed
 * so no fabricated audit event is shown to operators.
 */
export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <h1 className="text-xl font-bold tracking-tight text-ink">统一审计检索</h1>
      <p className="mt-1 text-[12px] text-slate-500">
        跨平台/运维/身份/Provider 审计源的只读检索；可见范围由服务端权限与 RLS 决定。
      </p>
      <div className="mt-6">
        <AuditSearchPanel />
      </div>
    </div>
  );
}
