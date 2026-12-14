import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft } from "lucide-react";

/**
 * 契约路由 /legal/{doc}。文档集合固定为隐私政策、服务条款、数据处理协议。
 * 内容为演示文本，正式版本须由各市场法律顾问确认后替换。
 */
const DOCS = {
  privacy: {
    title: "隐私政策",
    updated: "2026-12-01",
    sections: [
      {
        h: "1. 我们收集哪些数据",
        p: [
          "账户数据：邮箱、密码哈希、登录会话与设备标识。密码以不可逆方式存储，任何人（包括平台员工）都无法读取明文。",
          "商户与身份数据：商户名称、主体类型、KYC/KYB 材料、受益所有人信息。此类资料按敏感数据分级，采用 PII 遮罩与隔离存储。",
          "交易数据：订单、支付、退款、履约与结算记录。交易记录为财务事实，按法定保存期限留存。",
          "技术数据：请求日志、错误码与 request_id，用于排障与安全审计。审计日志不记录密码、令牌与完整证件号。",
        ],
      },
      {
        h: "2. 我们不做什么",
        p: [
          "GCOS 不建设广告模块，不将买家个人资料用于广告投放或画像售卖。",
          "我们不将敏感身份资料写入 URL、localStorage、sessionStorage 或前端日志。",
          "除法律要求或支付服务商合规审查外，不向第三方提供可识别个人身份的数据。",
        ],
      },
      {
        h: "3. 数据保留",
        p: [
          "账户数据在账户存续期间保留；账户关闭后进入宽限期，随后按各市场法定保留期处理。",
          "法律保留（legal hold）期间，相关数据不得删除，删除请求会被明确拒绝并说明依据。",
          "交易与财务记录按税务与反洗钱要求保留，保留期不因账户关闭而缩短。",
        ],
      },
      {
        h: "4. 你的权利",
        p: [
          "你可以请求访问、更正、导出或删除你的个人数据；删除请求受法定保留义务约束。",
          "你可以请求导出账户数据副本，导出内容与范围以可验证的身份核验为前提。",
          "你可以随时撤回非必要的数据处理同意，撤回不影响撤回前已进行的处理。",
        ],
      },
      {
        h: "5. 跨境传输",
        p: [
          "数据可能在各市场之间传输以提供服务。跨境传输依据各市场法律要求采取合同条款、本地化存储或其他合规机制。",
          "具体传输路径与保障措施在数据处理协议中列明。",
        ],
      },
    ],
  },
  terms: {
    title: "服务条款",
    updated: "2026-12-01",
    sections: [
      {
        h: "1. 角色界定",
        p: [
          "GCOS 是技术与 SaaS 平台，提供建站、商品、订单、履约、结算观察与合规工具。",
          "商户是商品与服务的卖方，独立承担商品合法性、描述真实性、交付义务与售后责任。",
          "平台不作为买卖合同的当事方，不承担商户与买家之间的履约责任，但依争议流程提供必要的证据与裁决支持。",
        ],
      },
      {
        h: "2. 准入与合规",
        p: [
          "商户须完成身份认证（KYC/KYB）与 Provider onboarding 后方可开展真实交易。",
          "真实资金流需逐市场审查并取得支付服务商书面批准。未获批前，支付处于隔离或模拟状态，界面会明确标注。",
          "平台可基于风险、合规或法律要求暂停或终止商户权限，并说明理由。",
        ],
      },
      {
        h: "3. 费用与结算",
        p: [
          "费用结构以签署的商务条款为准。页面展示的价格为演示占位，不构成报价。",
          "结算金额由 Provider 回报驱动，包含费用与退款抵扣。所有金额以服务端计算结果为准。",
          "商户对结算结果有异议时，应在结算周期内通过工单提出并附证据。",
        ],
      },
      {
        h: "4. 禁止行为",
        p: [
          "禁止上传恶意文件、侵权内容、违法商品或规避平台风控的行为。",
          "禁止利用平台从事欺诈、洗钱、逃避税务或侵犯他人知识产权的活动。",
          "禁止尝试越权访问其他租户数据、绕过权限校验或干扰平台稳定性。",
        ],
      },
      {
        h: "5. 责任限制",
        p: [
          "在法律允许的最大范围内，平台不对间接损失、利润损失或数据丢失承担责任。",
          "平台对服务的可用性目标以服务等级协议为准；本演示环境不提供任何可用性承诺。",
        ],
      },
    ],
  },
  dpa: {
    title: "数据处理协议",
    updated: "2026-12-01",
    sections: [
      {
        h: "1. 角色与范围",
        p: [
          "就买家个人数据而言，商户通常为数据控制者，GCOS 为数据处理者；就商户账户与计费数据而言，GCOS 为控制者。",
          "本协议适用于 GCOS 为提供服务而处理个人数据的全部活动，包括存储、传输、备份与技术支持访问。",
        ],
      },
      {
        h: "2. 处理指令",
        p: [
          "GCOS 仅按商户的书面指令与产品功能设定处理数据，不将数据用于自身目的。",
          "若法律要求 GCOS 处理数据超出指令范围，应事先通知商户，除非法律禁止通知。",
        ],
      },
      {
        h: "3. 安全措施",
        p: [
          "传输层使用 TLS；静态数据加密存储；敏感字段采用遮罩与最小化展示。",
          "实施基于角色的访问控制（RBAC）与租户隔离，权限由服务端 Guard 与行级安全策略强制。",
          "对管理操作留存审计日志，日志本身不包含密码、令牌与完整证件号。",
        ],
      },
      {
        h: "4. 子处理者",
        p: [
          "GCOS 可能使用支付、邮件、对象存储与安全扫描等子处理者。清单在签约时提供，变更前通知商户。",
          "GCOS 与子处理者签署同等数据保护义务，并对其合规性负责。",
        ],
      },
      {
        h: "5. 安全事件",
        p: [
          "发生个人数据泄露时，GCOS 应在知悉后尽快通知商户，并提供事件性质、影响范围与已采取措施。",
          "双方协作完成监管报送与受影响个人通知，费用按责任归属承担。",
        ],
      },
      {
        h: "6. 数据返还与删除",
        p: [
          "协议终止后，GCOS 按商户选择返还或删除个人数据，法律要求保留的除外。",
          "删除为不可逆操作；处于法律保留状态的数据将在保留期结束后处理。",
        ],
      },
    ],
  },
} as const;

type DocKey = keyof typeof DOCS;

export function generateStaticParams() {
  return Object.keys(DOCS).map((doc) => ({ doc }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ doc: string }>;
}): Promise<Metadata> {
  const { doc } = await params;
  const d = DOCS[doc as DocKey];
  return { title: d ? `${d.title} · GCOS` : "合规文档 · GCOS" };
}

export default async function LegalPage({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  const d = DOCS[doc as DocKey];
  if (!d) notFound();

  return (
    <section className="bg-white py-16 lg:py-24">
      <div className="mx-auto max-w-3xl px-5 lg:px-8">
        <Link href="/" className="inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" /> 返回首页
        </Link>

        <span className="mt-8 block text-[12px] font-semibold uppercase tracking-wider text-brand-600">
          合规文档
        </span>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">{d.title}</h1>
        <p className="mt-2 text-[12px] text-slate-400">最近更新：{d.updated}</p>

        <div className="mt-6 flex gap-2 text-[12px]">
          {[
            ["privacy", "隐私政策"],
            ["terms", "服务条款"],
            ["dpa", "数据处理协议"],
          ].map(([k, label]) => (
            <Link
              key={k}
              href={`/legal/${k}`}
              className={`rounded-lg border px-3 py-1.5 transition ${
                k === doc
                  ? "border-brand-400 bg-brand-50 text-brand-700"
                  : "border-surface-line text-slate-600 hover:bg-slate-50"
              }`}
            >
              {label}
            </Link>
          ))}
        </div>

        <div className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <div className="flex gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p className="text-[12px] leading-6 text-amber-800">
              以下为演示文本，用于展示信息结构。<strong>不构成法律意见，也不构成商业发布许可。</strong>
              正式条款须经各市场法律顾问确认后发布，实际义务以签署版本为准。
            </p>
          </div>
        </div>

        <article className="mt-10 space-y-9">
          {d.sections.map((s) => (
            <section key={s.h}>
              <h2 className="text-[15px] font-semibold text-ink">{s.h}</h2>
              <div className="mt-3 space-y-3">
                {s.p.map((t, i) => (
                  <p key={i} className="text-[13px] leading-7 text-slate-600">
                    {t}
                  </p>
                ))}
              </div>
            </section>
          ))}
        </article>

        <div className="mt-12 border-t border-surface-line pt-6 text-[12px] text-slate-500">
          有疑问？请查阅{" "}
          <Link href="/help" className="text-brand-600 hover:underline">
            帮助中心
          </Link>{" "}
          或{" "}
          <Link href="/contact" className="text-brand-600 hover:underline">
            联系我们
          </Link>
          。
        </div>
      </div>
    </section>
  );
}
