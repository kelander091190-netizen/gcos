#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
GCOS-PRD-POST-PHASE123-TRACEABILITY-REBASELINE-001
Builds appendix-28 items and v2.2 new/supplementary MUST clauses as separate
statistical cohorts (never merged into the 136 denominator).
"""
import json
from pathlib import Path

OUT = Path(__file__).resolve().parent / "data"
STATUS_NAME = {"A":"COMPLETE_AND_ACCEPTED","B":"IMPLEMENTED_NOT_FULLY_VERIFIED","C":"PARTIALLY_IMPLEMENTED",
               "D":"MOCK_ONLY","E":"NOT_IMPLEMENTED","F":"EXTERNALLY_BLOCKED","G":"DEFERRED"}

# 28 appendix items: PMF 6 + FX 7 + PC 7 + DEC 8. Original-audit grouped rows are
# expanded to individual IDs with the group status retained unless Phase evidence changed it.
appendix = []
pmf = [
    ("PMF-001","附录F.9","A","系统不依API key自动开Live; .env默认mock/B=false","deployment-environment.test","POST_E SEC-05 PARTIAL","配置闸门存在, 无真实Provider消费"),
    ("PMF-002","附录F.9","C","financial-ledger记录交易/费用/结算口径(observation-only)","financial-ledger tests","FINAL SOURCE GATE PASS","Mock范围可重建资金流图, 真实资金未验证"),
    ("PMF-003","附录F.9","A","无GCOS商户钱包/代收代付; dashboard文案明示","UI文案+安全扫描","POST_E SEC-01 PASS","架构与代码扫描无自营钱包"),
    ("PMF-004","附录F.9","A","ledger total不标withdrawable(OBSERVED_ONLY, journalId=null)","posting-services.test","SEC-01 PASS","账本为审计性子账"),
    ("PMF-005","附录F.9","F","Provider未提供字段不推导; 无adapter提供权威字段","无","POST_E SEC-02 PARTIAL","依赖Provider合同字段清单"),
    ("PMF-006","附录F.9","F","未确认capability保持disabled; 无registry","无","POST_E SEC-03 FAIL","无capability registry(ADM-004=D)"),
]
for rid,src,st,code,test,acc,gap in pmf:
    appendix.append(dict(id=rid,source=src,category="平台资金流",original_status=st,current_status=st,
        code=code,test=test,accept=acc,gap=gap,phase_mapping="Phase1/2/3未改变该附录项状态",
        evidence="docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md §二"))

for i in range(1,8):
    appendix.append(dict(id=f"FX-{i:03d}",source="附录H.5",category="四币种FX场景",original_status="E",current_status="E",
        code="全局grep fxQuote=0, 无FX Quote/汇率快照实现",test="无",accept="无",
        gap="七项FX场景均未实现(PRD H详细规格); 控制章0.3将FX基本快照列P0-C但详细FX降级",
        phase_mapping="Phase1/2/3未涉及FX域",evidence="docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md §二"))

for i in range(1,8):
    appendix.append(dict(id=f"PC-{i:03d}",source="附录G.5",category="Payout Center场景",original_status="D",current_status="D",
        code="payout仅文案/类型; identity payout-eligibility为状态展示",test="financial-observation.test.ts",accept="SEC-01 PASS(无钱包)",
        gap="Payout中心为Provider状态展示场景, 无真实payout且多场景未实现",
        phase_mapping="Phase1/2/3未涉及Payout Center",evidence="docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md §二"))

for i in range(1,9):
    appendix.append(dict(id=f"DEC-{i:03d}",source="附录M",category="创始人默认值/决策项",original_status="G",current_status="G",
        code="PRD记录为建议默认值/待确认(部分已在决策包批准)",test="无(决策项)",accept="决策记录",
        gap="默认值为决策项, 非工程功能; 需按创始人决策登记执行",
        phase_mapping="Phase1/2/3仅提交决策请求, 未代为决定",evidence="docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md §二"))

# v2.2 new/supplementary MUST clauses (control chapter 0.1-0.6 + supplement sections A-N).
# Extracted verbatim from PRD_V22_SOURCE.md; each given a stable V22-* trace ID.
v22 = [
 ("V22-0.1","控制章0.1","版本唯一基线规则","A","v2.2 FULL为唯一当前基线; v2.1详细继承, 旧版仅档案","本任务即以v2.2为唯一基线核对; 未发现冲突项","保持"),
 ("V22-0.2","控制章0.2","七领域修订覆盖(Provider B/商业闭环/MVP/币种FX/增长/内容信任/AI治理)","B","部分落地: Provider B骨架+零Fee冻结+五语言官网+AI任务追踪; LTP/Commercial Pilot/FX真实换汇未做","Phase1/2/3覆盖账户/类别/对账/outbox, 商业闭环与FX仍缺","需LTP+FX+内容信任SOP"),
 ("V22-0.3","控制章0.3","P0/P0.5/P1/P2优先级覆盖矩阵(降级不删ID)","A","0.3矩阵已应用; 降级项(CMS-001~003/STORE-003/CAT-006~007/USAGE)保留ID与验收定义","本矩阵current_priority列已按0.3重映射","保持"),
 ("V22-0.4","控制章0.4","成功指标分层: Mock E2E / LTP / Commercial Pilot Exit","B","Mock E2E有CI与浏览器E2E证据; LTP与Pilot Exit未启动(Provider资金归属证据缺失)","Phase3浏览器E2E六场景属Mock层, 非LTP","LTP需真实Provider corridor"),
 ("V22-0.5","控制章0.5","首发Corridor七字段必须先决策","E","corridor表空白; GCOS/Provider签约实体、merchant/buyer corridor、垂直、币种、费率均未决","Phase1/2/3均未代决, 保持fail-closed","创始人决策(硬Gate)"),
 ("V22-0.6","控制章0.6","完整阅读方式与Provider字段不得虚构","A","本任务按0.1→01-30章→附录F-N顺序核对; 未虚构任何Airwallex字段/endpoint","冻结边界要求已遵守","保持"),
 ("V22-B1-M","补充B1","访客下单Guest Principal+Secure/HttpOnly/SameSite Cookie+不得仅凭订单号认领","A","0020 guest_order_trust_anchor + Buyer/Guest D-1~D13全批准 + PG16 D-7 PASS + 浏览器认领路径","Buyer链路已冻结验收","保持"),
 ("V22-B1-D","补充B1","认领链接30min/验证码10min/最多5次(DEFAULT)","B","要点存在但参数需与安全配置对齐核实; 认领流程有实现, 精确TTL默认值未独立验收","Phase1账户令牌30min/5次同形实现","核实并冻结参数"),
 ("V22-B2-1","补充B2","邮箱修改须验证当前身份+MFA, 高风险冻结24h通知旧邮箱","E","auth模块无邮箱变更验证流程(AUTH-006=C)","Phase1明确: 邮箱变更验证未实现","P1账户安全"),
 ("V22-B2-2","补充B2","账户合并须双方证明控制权+合并预览+二次确认","E","无账户合并API","Phase1/2/3未涉及","P1账户安全"),
 ("V22-B2-3","补充B2","Owner转移须现任发起+接收接受+再认证+审计+检查未完成事项","E","无Owner转移工作流(TEN-003/004仍C)","Phase1/2/3未涉及","P1租户治理"),
 ("V22-B2-4","补充B2","Owner灾难场景人工恢复: 证据+两名审核员maker-checker+冷静期+审计","E","无灾难恢复流程","Phase1/2/3未涉及","P1租户治理"),
 ("V22-B2-5","补充B2","平台支持不能绕过双人审批直接更换Owner","E","无双人审批机制","Phase1/2/3未涉及","P1租户治理"),
 ("V22-C1-M","补充C1","slug规范化: 小写ASCII/3-40/单连字符/禁保留词","A","store.dto.ts @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/); 浏览器E2E公开店铺slug可用","Phase3 HTTP+浏览器验证slug路径","保持"),
 ("V22-C1-D","补充C1","软删除后slug 90天冷却, 涉欠款/欺诈不自动释放(DEFAULT)","E","无冷却期实现","Phase1/2/3未涉及","P0.5治理"),
 ("V22-C2-M","补充C2","自定义域名不得作登录信任依据; Cookie/CORS/OAuth用平台白名单","A","商户gcos_session与平台gcos_platform_session独立cookie域; 浏览器E2E验证平台401隔离","Phase3浏览器E2E边界验证","保持; 自定义域名功能本身降级P0.5"),
 ("V22-C3-M","补充C3","委托表单字段限定9类, 禁任意HTML/脚本/iframe/表达式","C","fulfillment service-profiles有元数据, 但未强制字段类型白名单与禁HTML断言","内部平台C工作包部分覆盖","补Schema校验"),
 ("V22-D1-1","补充D1","Draft与Published Version分离, 发布创建不可变版本号","C","product有status/version审计字段; 不可变版本快照与草稿隔离未完全建模","Phase3验证发布闸门但未验证版本不可变","补version快照"),
 ("V22-D1-2","补充D1","订单引用product_version_id与报价快照, 禁止当前商品表反算","B","quote-request-hash-v2含productVersionId/feePolicyVersion; 订单引用链部分实现","Phase3 Checkout生成requestHashV2/resultDigest","完成订单→版本引用运行态"),
 ("V22-D1-3","补充D1","待付款Quote到期不沿用旧价, 返回须重新报价+展示差异+再确认","A","QUOTE_TTL_MS=30min(BASE-002); PRICE_CHANGED拒绝; D-7冻结; 浏览器/HTTP验证","Phase3 Checkout运行态+幂等重放","保持"),
 ("V22-D1-4","补充D1","有支付Intent的订单不因改价变更金额; Intent失效须重新Quote","A","D-7冻结request_hash+PRICE_CHANGED; Phase3幂等重放同digest不重复建单","Phase3运行态确认","保持"),
 ("V22-D1-5","补充D1","下架阻止新购物车/Quote, 不自动取消已付款订单","B","有状态检查, 完整运行态未验证","Phase1/2/3无专项验证","补负向测试"),
 ("V22-D3-D","补充D3","Quote TTL 15min/72h DEFAULT + 服务端冻结字段(hash/expires_at/版本)","B","实际冻结30min(D-3批准值, 与DEFAULT 15min不同); quote snapshot字段齐; 定制委托72h未实现","D-3已批准30min冻结; Phase3运行态确认TTL生效","创始人已定30min; 72h委托TTL待决"),
 ("V22-E2-M","补充E2","退款原币种原渠道发起, 禁静默换汇; Provider不支持则人工流程","B","R2 refund_request有currency/principal_minor原币种字段; 真实Provider退款阻断","Phase3确认历史14单原币种, 新数据端到端未做","Provider授权后验证"),
 ("V22-E3-D","补充E3","百分比费用用基点整数, 每项独立half-up舍入到最小单位(DEFAULT)","A","金额一致P0门禁 + basis points实现 + 零费用ZERO_HASH冻结语义","Phase3 Quote金额1000/0/1000一致","保持"),
 ("V22-F1-D","补充F1","普通站内通知180天归档; 财务/安全/争议按法定保留; 已读仅改read_at(DEFAULT)","C","ops.notification无归档/保留实现; NOT-002仍C","Phase3 outbox跨进程验收但无保留策略","补保留策略"),
 ("V22-H4-M","补充H4","OpenAPI 3.1 YAML纳入Git, 前后端以契约为准","B","SwaggerModule生成OpenAPI, 但YAML落库/Git契约门禁未验证","Phase1/2/3无契约治理专项","补契约门禁"),
]

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT/"appendix_28.json").write_text(json.dumps(appendix,ensure_ascii=False,indent=2),encoding="utf-8")
    v22rows=[dict(id=i,source=s,name=n,status=st,code=c,evidence=e,gap=g) for i,s,n,st,c,e,g in v22]
    (OUT/"v22_supplementary.json").write_text(json.dumps(v22rows,ensure_ascii=False,indent=2),encoding="utf-8")
    import collections
    print("APPENDIX",len(appendix),dict(sorted(collections.Counter(x['current_status'] for x in appendix).items())))
    print("V22",len(v22rows),dict(sorted(collections.Counter(x['status'] for x in v22rows).items())))

if __name__=="__main__":
    main()
