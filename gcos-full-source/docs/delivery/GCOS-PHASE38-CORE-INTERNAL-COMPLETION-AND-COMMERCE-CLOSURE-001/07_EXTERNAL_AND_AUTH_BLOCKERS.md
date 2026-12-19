# 外部依赖与授权阻塞清单（不改变上线结论）

## 外部阻塞（BLOCKED_EXTERNAL，8 项）
ONB-003 / PAY-006 / PAY-009 / ADM-004 / GEO-001 / GEO-003 / GEO-004 / GEO-005
- 依赖真实 KYC/KYB、Corridor、税务、法律合同或外部身份服务。
- 本轮未启用任何真实 Provider，未伪造能力，状态保持。

## 授权阻塞（BLOCKED_AUTH，6 项）
STORE-003 / CAT-006 / CAT-007 / CAT-008 / PAY-013 / GEO-002
- 属已降级 P0.5/P1 需求，擅自定义提升会越权；保持授权门禁。

## PARTIAL 中属外部/授权边界的部分
- 真实 Provider 退款/支付/续费收费（ORD/FEE/PAY/SUB）：内部逻辑保留，真实资金不动。
- MinIO/ClamAV/BullMQ 真实运行态（FILE-003）：Mock 扫描不写成真实。
- 邮件/短信真实送达（NOT-001/003）：outbox NOOP 已披露。
- 真实 FX 汇率（GEO-006）：无真实源保持不可用。
- 商业定价（USAGE-003）：NOT_PRICED，不虚构金额。
- 生产 DB 持久化模式切换（SUB-002）：默认 memory adapter 属授权边界，本轮未改。
- DEFINER 权限/owner 调整（NEW_GAP-001~004）：需创始决策，见 05。

## NOT_IMPLEMENTED（1 项）
OPS-005 灾备与服务连续性：内部恢复演练 Service 已存在（OPS-004），但生产级灾备需真实基础设施与授权，保持 NOT_IMPLEMENTED，不冒充完成。

## 结论
商业准备度 **NOT_READY**、生产部署准备度 **NOT_READY** 的依据即上述阻塞；本轮修复不改变该结论。
