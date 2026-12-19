// Phase16: build the evidence index + archive manifest for all 11 deliverables.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/internal-readiness/phase16');

const DELIVERABLES = [
  ['01', 'P16_FINAL_AUDIT_REPORT.md', 'Phase16 总体审计报告'],
  ['02', 'P16_REQUIREMENT_TRACEABILITY_MATRIX.md', '全量 PRD Requirement Traceability Matrix'],
  ['03', 'P16_HISTORY_VERIFICATION.md', 'Phase 1–15 历史交付独立核验报告'],
  ['04', 'P16_THREE_SIDE_E2E_AUDIT.md', '买家/商户/平台端到端业务流程与验证报告'],
  ['05', 'P16_SECURITY_DB_AUDIT.md', '安全、权限、租户隔离和数据库审计报告'],
  ['06', 'P16_ARCHITECTURE_DEBT_REPORT.md', '架构一致性与技术债报告'],
  ['07', 'P16_W3_PRODUCT_VISUAL_AUDIT.md', 'W3 产品完整度和视觉质量审计报告'],
  ['08', 'P16_F_COMPLETION_RATE_REPORT.md', 'PRD 完成率统计报告'],
  ['09', 'P16_RISK_GAP_REGISTER.md', 'P0–P3 风险及缺口清单'],
  ['10', 'P16_ROADMAP.md', '后续实施路线图与逐项验收标准'],
  ['11', 'P16_A_SPEC_INVENTORY.md', '正式需求与规范汇总'],
];

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

const index = [];
for (const [no, name, desc] of DELIVERABLES) {
  const fp = path.join(OUT, name);
  const exists = fs.existsSync(fp);
  index.push({
    no, name, description: desc, exists,
    bytes: exists ? fs.statSync(fp).size : 0,
    sha256: exists ? sha256(fp) : null,
  });
}

// Supporting evidence files.
const evidenceDir = path.join(OUT, 'evidence');
const support = fs.existsSync(evidenceDir)
  ? fs.readdirSync(evidenceDir).map((f) => {
      const fp = path.join(evidenceDir, f);
      return { name: `evidence/${f}`, bytes: fs.statSync(fp).size, sha256: sha256(fp) };
    })
  : [];

const jsonOut = {
  audit: 'GCOS-PHASE16-FULL-PLATFORM-AUDIT-AND-PRD-TRACEABILITY-001',
  generatedAt: new Date().toISOString(),
  deliverables: index,
  supportingEvidence: support,
  missingCount: index.filter((x) => !x.exists).length,
  totalBytes: index.reduce((a, x) => a + x.bytes, 0) + support.reduce((a, x) => a + x.bytes, 0),
};
fs.writeFileSync(path.join(OUT, 'P16_EVIDENCE_INDEX.json'), JSON.stringify(jsonOut, null, 2));

const md = [];
md.push('# Phase16 完整证据索引和归档清单');
md.push('');
md.push(`审计编号：\`GCOS-PHASE16-FULL-PLATFORM-AUDIT-AND-PRD-TRACEABILITY-001\``);
md.push(`生成时间：${jsonOut.generatedAt}`);
md.push('');
md.push('## 1. 11 份正式交付物');
md.push('| # | 文件 | 说明 | 状态 | 字节 | SHA-256 |');
md.push('| --- | --- | --- | --- | ---: | --- |');
for (const d of index) {
  md.push(`| ${d.no} | ${d.name} | ${d.description} | ${d.exists ? '已归档' : '**缺失**'} | ${d.bytes} | ${d.sha256 ? d.sha256.slice(0, 16) + '…' : '—'} |`);
}
md.push('');
md.push(`**交付物完整性：${index.filter((x) => x.exists).length}/11，缺失 ${jsonOut.missingCount}。**`);
md.push('');
md.push('## 2. 支撑证据文件');
md.push('| 文件 | 字节 | SHA-256 |');
md.push('| --- | ---: | --- |');
for (const s of support) md.push(`| ${s.name} | ${s.bytes} | ${s.sha256.slice(0, 16)}… |`);
md.push('');
md.push('## 3. 归档边界');
md.push('- 全部交付物位于 `docs/internal-readiness/phase16/`，权威源 PRD docx 哈希 `771f4cd7…132fd` 未改动。');
md.push('- 本阶段为只读审计 + 文档产物；未修改源码、配置、数据库、冻结守卫或 V2 控制表。');
md.push('- 凭据文件（`.local.json`）未进入本索引；虚构账号仅 `@example.test`/`@example.invalid`。');
md.push('- 未连接生产 DB、未执行生产 Migration、未启用商业 MFA enforce、未接入真实 Provider。');
fs.writeFileSync(path.join(OUT, 'P16_EVIDENCE_INDEX.md'), md.join('\n'));

console.log('deliverables', index.filter((x) => x.exists).length + '/11', 'missing', jsonOut.missingCount);
console.log('support files', support.length, 'total bytes', jsonOut.totalBytes);
