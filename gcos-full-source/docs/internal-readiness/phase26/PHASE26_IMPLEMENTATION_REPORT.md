# Phase 26 核心商业闭环缺陷收敛 — 实施总报告

任务：`GCOS-PHASE26-COMMERCE-CLOSURE-REMEDIATION-001`
正式工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 1. 备份与基线

- 读取 Phase25 最终判定、实施报告、API/DB/浏览器报告，以及新版 UI 合入报告。
- 修改前完整备份：`GCOS_BACKUP_20261211_050532`（61,559 文件 / 11,850,250,210 bytes / CRC PASS / 恢复样本 12/12 PASS / 4 份历史备份保留 / `--no-prune`）。Phase25 的 `003438` 仍保留且未被当作本轮备份。
- 修改前哈希记录：`PRE_CHANGE_HASHES.txt`。

## 2. 实际代码变更

| 文件 | 变更 |
| --- | --- |
| `apps/api/src/platform/category-policy.service.ts`（新增） | 幂等默认分类初始化 + 平台查询/审计写入适配；初始化不改已有行 |
| `apps/api/src/platform/platform.module.ts` / `platform.controller.ts` | 注册服务并新增 `GET /platform/category-policies`、`GET /:code`、`POST /:code`（平台 Guard + 权限位） |
| `apps/api/src/files/presign.ts`（新增） | 内部 S3 Endpoint 与对外签名 Endpoint 分离；生产缺公开 Endpoint 时 fail-closed |
| `apps/api/src/files/file.service.ts` / `order/order.service.ts` | 两处下载签名改用 `presignDownload` |
| `apps/api/src/cart/cart.postgres.integration.test.ts` | 冻结库名断言改为显式隔离库白名单断言，不再误报文件 FAIL，也未无条件跳过 |
| `apps/api/src/files/presign.test.ts`（新增） | 公开 Endpoint 隔离与生产 fail-closed 测试 |
| `apps/api/src/platform/category-policy.service.test.ts`（新增） | 默认策略幂等初始化与审计写入缺失时 fail-closed 测试 |
| `docs/internal-readiness/phase26/0047_..._PROPOSED_NOT_EXECUTED.sql` | 建议迁移（含审计 DEFINER 函数），**未执行、未放入 infrastructure/db、未改迁移账本** |

## 3. 模块结论摘要

- A 分类策略：应用启动时幂等种子已真实运行；平台只读 API 可用；写操作因审计 DEFINER 函数未安装而 fail-closed（BLOCKED_AUTH），未伪造成功。
- B 文件安全：本机无 MinIO/ClamAV/BullMQ 镜像与网络拉取授权，真实上传扫描链 BLOCKED_EXTERNAL；未用 SQL 夹具冒充。
- C 下载 URL：代码层已分离内部 Endpoint；隔离环境可配置公开域名；生产无公开 Endpoint 时拒绝签名。
- D 退款证据：追踪到 422 来自 `MOCK_ONLY_ORDER_BINDING` 证据缺失；不降低规则，保留 BLOCKED。
- E 购物车认领：现有 fail-closed 行为保留；未用邮箱自动合并。
- F 履约持久化：数字权益走 `delivery_entitlement`（非 0043）；服务履约仍 BLOCKED_AUTH。
- G MerchantEntityBinding：0043 只读审查完成，未执行迁移。
- H 测试质量：cart 断言修复后 12 passed / 2 skipped，文件级 FAIL 消除。
- I 浏览器：新版 UI 无分类策略页面；未新增 UI 页面（本轮禁止重设计），相关交互标 NOT_IMPLEMENTED。

## 4. 停止

未执行 0043/0044/0046；未改支付/退款/资金语义；生产 DB、Provider、资金、真实身份均未触碰。等待独立审查，不自动开始下一轮。
