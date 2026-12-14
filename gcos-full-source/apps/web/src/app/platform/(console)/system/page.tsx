import { Activity, AlertTriangle, Server, Database, RefreshCcw } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge, Stat } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";

export default function OpsPage() {
  return (
    <>
      <PageHeader
        title="系统运维"
        desc="环境隔离、队列重试与 DLQ、告警基线、CI/CD 合并门禁。"
        breadcrumb={["平台后台", "系统", "系统运维"]}
        cap="OPS"
        actions={<Badge tone="green">production</Badge>}
      />
      <CapabilityBanner
        cap="OPS"
        detail="当前运维数据为内部模拟（NOOP / INTERNAL_SIMULATION），不代表真实系统运行状态。真实运维接口接入后替换。"
      />
      {/* D-03：每个指标卡逐项标注 NOOP / INTERNAL_SIMULATION，避免静态值被当作真实运行态 */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge tone="slate">NOOP</Badge>
        <Badge tone="slate">INTERNAL_SIMULATION</Badge>
        <span className="text-[11px] text-slate-500">以下四项均为设计示例值，未接真实探针，不代表真实系统健康状态。</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="API 5xx（NOOP）" value="示例 0.3%" hint="未接真实探针 · 阈值仅示意" icon={<Activity className="h-4 w-4" />} />
        <Stat label="队列积压（NOOP）" value="示例 24" hint="未接真实队列 · DLQ 数仅示意" icon={<RefreshCcw className="h-4 w-4" />} />
        <Stat label="数据库（NOOP）" value="示例 健康" hint="未接真实探针 · 不代表已验证" icon={<Database className="h-4 w-4" />} />
        <Stat label="CI 门禁（NOOP）" value="示例 通过" hint="未接真实 CI · 不代表已验证" icon={<Server className="h-4 w-4" />} />
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="环境隔离" desc="配置分层：代码/环境变量/Secret Manager/数据库政策" />
          <CardBody className="space-y-2">
            {[
              ["local", "Docker · Mock 支付 · 合成数据", "green"],
              ["dev", "共享开发 · 沙盒邮件 · Mock 支付", "green"],
              ["staging", "生产等效 · 禁止真实支付 Live", "amber"],
              ["production", "Secret Manager · 经批准 Provider Live", "red"],
            ].map(([env, desc, tone]) => (
              <div key={env} className="flex items-center gap-3 rounded-lg border border-surface-line p-3">
                <Badge tone={tone as "green" | "amber" | "red"}>{env}</Badge>
                <span className="text-[12px] text-slate-600">{desc}</span>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="队列与 DLQ" desc="BullMQ 重试策略 · 重放必须检查幂等键" />
          <CardBody className="space-y-2">
            {[
              ["邮件/非关键通知", "5 次 · 指数退避", "4"],
              ["文件扫描", "3 次 · 1m/5m/15m", "0"],
              ["Provider webhook", "10 次 · 先持久化 inbox", "0"],
              ["对账任务", "3 次 · 差异进工单", "0"],
            ].map(([name, policy, dlq]) => (
              <div key={name} className="flex items-center gap-3 rounded-lg border border-surface-line p-3">
                <span className="flex-1">
                  <span className="block text-[12px] font-medium text-ink">{name}</span>
                  <span className="block text-[10px] text-slate-400">{policy}</span>
                </span>
                <Badge tone={dlq === "0" ? "green" : "amber"}>DLQ {dlq}</Badge>
              </div>
            ))}
          </CardBody>
        </Card>
      </div>
      <div className="mt-5 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-[12px] leading-5 text-amber-800">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>禁止 .env、私钥、Webhook Secret、数据库密码、真实客户文件进入 Git。恢复演练每季度一次，验证账本借贷平衡与租户隔离。</span>
      </div>
    </>
  );
}
