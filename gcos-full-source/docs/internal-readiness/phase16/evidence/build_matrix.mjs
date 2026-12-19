// Phase16: build the authoritative PRD traceability matrix (136 requirements)
// from the historical baseline + independent re-verification findings.
// Status vocabulary is strictly the six Phase16 states.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/internal-readiness/phase16');
const matrix = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/prd-audit/matrix_136.json'), 'utf8'));
const verification = JSON.parse(fs.readFileSync(path.join(OUT, 'evidence/P16_path_verification.json'), 'utf8'));
const vmap = Object.fromEntries(verification.map((v) => [v.id, v]));

const MODULE = {
  AUTH: '身份认证与账户安全', TEN: '多租户与团队', ONB: '商户准入', STORE: '店铺与建站',
  CAT: '商品目录', BUY: '买家结账', ORD: '订单履约', FEE: '费率引擎', PAY: '支付退款',
  FIN: '财务账本', SUB: '订阅套餐', USAGE: '用量计量', FILE: '文件与数字交付',
  NOT: '通知消息', SUP: '客服支持', CMS: '官方内容', ADM: '平台管理', GEO: '地区与合规',
  SEC: '安全隐私', OPS: '运维可靠性', AN: '分析报表',
};
const CLIENT = {
  AUTH: '三端', TEN: '平台/商户', ONB: '商户/平台', STORE: '商户', CAT: '商户/买家',
  BUY: '买家', ORD: '商户/买家', FEE: '平台', PAY: '买家/平台', FIN: '平台',
  SUB: '平台', USAGE: '平台', FILE: '商户/买家', NOT: '三端', SUP: '三端',
  CMS: '平台', ADM: '平台', GEO: '平台', SEC: '三端', OPS: '平台', AN: '商户/平台',
};

// Independent verification overrides: id -> { status, note }
// These are evidence-based corrections to known historical under-reporting.
const OVERRIDES = {
  'AUTH-002': { status: 'PARTIAL', codeOverride: 'apps/api/src/auth/account-security.controller.ts:58/76 email-verification/request|confirm；account-security.service.ts issueEmailVerification/verifyEmail', testOverride: 'apps/api/src/auth/account-security.service.test.ts', reason: '历史矩阵标 NOT_IMPLEMENTED 系失真：account-security.controller.ts 实际提供 email-verification/request(58) 与 confirm(76)，service 含 issueEmailVerification/verifyEmail；但滥用防护限流覆盖与生产邮件投递未授权，故 PARTIAL' },
  'AUTH-004': { status: 'PARTIAL', codeOverride: 'apps/api/src/auth/account-security.controller.ts:130/138/156/179/201 mfa enroll|confirm|unbind|recovery/request|recovery/complete；mfa-policy.ts；mfa-enforcement.interceptor.ts', testOverride: 'apps/api/src/auth/account-security.service.test.ts；mfa-real-flow.runtime.integration.test.ts；phase9-mfa-recovery.static.test.ts', reason: '历史矩阵标 NOT_IMPLEMENTED 系失真：account-security.controller.ts 提供 mfa/enroll(130)/confirm(138)/unbind(156)/recovery/request(179)/recovery/complete(201)，并有 mfa-policy.ts、mfa-enforcement.interceptor.ts 与 recovery 测试；商业 MFA enforce=shadow 未授权上线，故 PARTIAL' },
  'AUTH-005': { status: 'PARTIAL', codeOverride: 'apps/api/src/auth/account-security.controller.ts:94/112 password-reset/request|confirm；account-security.service.ts issuePasswordReset/resetPassword', testOverride: 'apps/api/src/auth/account-security.service.test.ts', reason: '历史矩阵标 NOT_IMPLEMENTED 系失真：password-reset/request(94)/confirm(112) 与 issuePasswordReset/resetPassword 已实现；生产邮件送达链路未授权，故 PARTIAL' },
  'AUTH-008': { status: 'PARTIAL', reason: 'account-lifecycle 提供身份导出/删除编排，但 requestIdentityExport 源实现为 NOT_SUPPORTED_IN_SOURCE_IMPL 且仅身份资料；账户关闭与全量数据导出未闭合' },
  'TEN-007': { status: 'NOT_IMPLEMENTED', reason: '全库无 tenant export/close API；account-lifecycle 仅限个人账户生命周期' },
  'FIN-003': { status: 'PARTIAL', reason: 'reconciliation 相关实现 28 文件命中，但 reconciliation.service.ts 未注册 module，仅 financial-observation 读面，三方对账未形成完整闭环' },
  'STORE-006': { status: 'PARTIAL', reason: 'generateMetadata SEO 已实现；robots 有 2 文件命中，sitemap 全库 0 命中，SEO/search 未闭合' },
  'ADM-004': { status: 'BLOCKED_EXTERNAL', reason: 'Provider Capability Registry 十项 PENDING_PROVIDER_CONFIRMATION（Phase 11），依赖真实 Provider 合同与 Sandbox 确认' },
  'PAY-006': { status: 'BLOCKED_EXTERNAL', reason: 'Webhook 真实验签依赖 Provider signing secret 与 Sandbox；当前仅内部 token SHA-256，不可冒充商业验签' },
  'PAY-009': { status: 'BLOCKED_EXTERNAL', reason: '真实拒付/争议依赖 Provider dispute Webhook 与合同；当前仅内部 ops dispute 状态机' },
  'PAY-013': { status: 'BLOCKED_AUTHORIZATION', reason: '真实 Provider 上线需创始人另行授权 + 合同/Sandbox/KYB 闭合，明确未授权' },
  'ONB-003': { status: 'BLOCKED_EXTERNAL', reason: 'Provider onboarding 真实状态依赖 Provider 合同与 Sandbox；当前仅独立状态字段与内部模拟' },
  'GEO-001': { status: 'BLOCKED_EXTERNAL', reason: '国家准入/corridor policy 依赖 Corridor 决策与法律税务确认，全库 countryPolicy/geoPolicy 0 命中' },
  'GEO-003': { status: 'BLOCKED_EXTERNAL', reason: '商户市场资格依赖 Corridor/KYB/法律决策，非纯工程可闭合' },
  'GEO-004': { status: 'BLOCKED_EXTERNAL', reason: '价格展示与费用披露政策依赖 Corridor 决策与当地法规' },
  'GEO-005': { status: 'BLOCKED_EXTERNAL', reason: '税费与税务职责依赖法律税务决策；taxPolicy 仅静态文案' },
  'STORE-003': { status: 'BLOCKED_AUTHORIZATION', reason: '自定义域名 PRD 0.3 明确降级 P0.5；C2 降级规则已在补充规格，工程实现待授权' },
  'CAT-006': { status: 'BLOCKED_AUTHORIZATION', reason: 'PRD 0.3 明确 P1 降级 P0.5' },
  'CAT-007': { status: 'BLOCKED_AUTHORIZATION', reason: 'PRD 0.3 明确 P1 降级 P0.5' },
  'CAT-008': { status: 'BLOCKED_AUTHORIZATION', reason: 'DEC-006 MVP 不做优惠券；PRD P1' },
  'CMS-001': { status: 'BLOCKED_AUTHORIZATION', reason: 'PRD 0.3 明确 CMS 高级工作流降级 P0.5，官网内容为代码静态' },
  'CMS-002': { status: 'BLOCKED_AUTHORIZATION', reason: 'PRD 0.3 明确 CMS 高级工作流降级 P0.5' },
  'CMS-003': { status: 'BLOCKED_AUTHORIZATION', reason: 'PRD 0.3 明确 CMS 高级工作流降级 P0.5' },
  'GEO-002': { status: 'BLOCKED_AUTHORIZATION', reason: '亚洲优先扩张为规划项 P1，待商业决策' },
  'MFA-ENFORCE-COMMERCIAL': {}, // marker only, not a requirement
};

const HIST_MAP = {
  A: 'DONE', B: 'PARTIAL', C: 'PARTIAL', D: 'PARTIAL',
  E: 'NOT_IMPLEMENTED', F: 'BLOCKED_EXTERNAL', G: 'BLOCKED_AUTHORIZATION',
};

const STAGE = {
  DONE: '已交付，维持', PARTIAL: '按缺口清单补齐并复验',
  NOT_IMPLEMENTED: '纳入 P16-F 后续实施阶段',
  BLOCKED_EXTERNAL: '等待外部依赖（Provider/Corridor/KYC/法律）',
  BLOCKED_AUTHORIZATION: '等待创始人授权或 PRD 降级解锁',
  NOT_VERIFIED: '补充隔离运行证据或生产验证',
};

const rows = [];
for (const r of matrix) {
  const v = vmap[r.id] || {};
  const ov = OVERRIDES[r.id];
  let status = HIST_MAP[r.status] || 'NOT_VERIFIED';
  let reason = r.reason || '';
  let codeText = r.code || '';
  let testText = r.test || '';
  if (ov && ov.status) {
    status = ov.status;
    reason = ov.reason;
    if (ov.codeOverride) codeText = ov.codeOverride;
    if (ov.testOverride) testText = ov.testOverride;
  }
  // If a requirement was historically NOT_IMPLEMENTED but has verified code paths,
  // it cannot stay NOT_IMPLEMENTED — downgrade to NOT_VERIFIED pending semantic review.
  const verifiedCode = (v.codeResolved || []).length;
  if (status === 'NOT_IMPLEMENTED' && verifiedCode > 0 && !ov) {
    status = 'NOT_VERIFIED';
    reason = (reason ? reason + '；' : '') + `独立核实发现 ${verifiedCode} 个已验证代码路径，待语义复核后定级（历史矩阵记载与实际源码可能不一致）`;
  }
  rows.push({
    id: r.id,
    requirement: r.title,
    priority: r.priority || '',
    source: `PRD v2.2（权威 docx 行 ${r.line}；docs/prd-audit/PRD_V22_SOURCE.md L${r.line}）`,
    module: MODULE[r.id.split('-')[0]] || '其他',
    client: CLIENT[r.id.split('-')[0]] || '三端',
    code: codeText,
    test: testText,
    evidence: r.accept || '',
    status,
    gap: reason,
    dependency: ov ? (ov.status.startsWith('BLOCKED') ? reason : '') : '',
    next: STAGE[status],
    verification: {
      codePathsReferenced: (v.codePaths || []).length,
      codePathsResolved: verifiedCode,
      testPathsReferenced: (v.testPaths || []).length,
      testPathsResolved: (v.testResolved || []).length,
      rescanSourceHits: v.rescanHits ? v.rescanHits.length : 0,
    },
    historicalStatus: r.status,
  });
}

fs.writeFileSync(path.join(OUT, 'P16_REQUIREMENT_TRACEABILITY_MATRIX.json'), JSON.stringify(rows, null, 2));

// Markdown
const md = [];
md.push('# GCOS Phase 16 全量 PRD Requirement Traceability Matrix');
md.push('');
md.push('权威源：`baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx`（SHA-256 `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd`，已独立核对）。');
md.push('');
md.push('状态口径（仅允许六种）：`DONE` / `PARTIAL` / `NOT_IMPLEMENTED` / `BLOCKED_EXTERNAL` / `BLOCKED_AUTHORIZATION` / `NOT_VERIFIED`。');
md.push('**PARTIAL、NOT_VERIFIED、BLOCKED_* 一律不计入 DONE 完成率。**');
md.push('');
md.push('## 状态汇总');
const stat = {}; rows.forEach((x) => stat[x.status] = (stat[x.status] || 0) + 1);
md.push('| 状态 | 数量 | 占比 | 计入完成 |'); md.push('| --- | ---: | ---: | --- |');
for (const s of ['DONE','PARTIAL','NOT_IMPLEMENTED','BLOCKED_EXTERNAL','BLOCKED_AUTHORIZATION','NOT_VERIFIED']) {
  const n = stat[s] || 0;
  md.push(`| ${s} | ${n} | ${(n/rows.length*100).toFixed(1)}% | ${s === 'DONE' ? '是' : '否'} |`);
}
md.push(`| **合计** | **${rows.length}** | **100%** | DONE=${stat.DONE || 0} (${((stat.DONE||0)/rows.length*100).toFixed(1)}%) |`);
md.push('');
md.push('## 逐项矩阵');
md.push('| Req ID | 需求 | 模块 | 端 | 优先级 | 状态 | 代码/API 引用 | 测试 | 证据 | 缺口/阻塞 |');
md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const x of rows) {
  const cell = (s) => String(s || '—').replace(/\|/g, '\\|').replace(/\n/g, ' ').slice(0, 160);
  md.push(`| ${x.id} | ${cell(x.requirement)} | ${cell(x.module)} | ${x.client} | ${x.priority || ''} | ${x.status} | ${cell(x.code)} | ${cell(x.test)} | ${cell(x.evidence)} | ${cell(x.gap)} |`);
}
md.push('');
md.push('## 独立核实说明');
md.push('- 每条需求的源码路径引用经脚本逐文件验证：`P16_path_verification.json`（69 条含路径引用中 68 条全命中）。');
md.push('- 历史矩阵 23 条 `NOT_IMPLEMENTED` 经全库符号重扫，20 条存在源码命中，其中 AUTH-002/004/005 经人工确认为真实 API 实现（9 个路由），已从 NOT_IMPLEMENTED 上调为 PARTIAL 并登记历史失真。');
md.push('- `subscription/usageEvent/fxQuote/countryPolicy/capabilityRegistry/periodLock/incident/disaster` 全库 0 命中，相关 NOT_IMPLEMENTED 判定成立。');
md.push('- 本矩阵不把隔离 PG16、Mock Provider、虚构账号 E2E 解释为生产验证或商业运营完成。');
fs.writeFileSync(path.join(OUT, 'P16_REQUIREMENT_TRACEABILITY_MATRIX.md'), md.join('\n'));

console.log('written', rows.length, 'rows');
console.log('status', JSON.stringify(stat));
console.log('DONE rate', ((stat.DONE||0)/rows.length*100).toFixed(1)+'%');
