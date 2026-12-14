# MVP-02.1 · 文件病毒扫描与下载授权安全设计（创始人已批准 · APPROVED）

> 状态：**APPROVED · 阶段三实施基线**。创始人已完成阶段二五项 OPEN 决策，正式授权实施。
> 范围：仅文件安全（扫描 + 下载授权 + 对象完整性）；不触碰订单/支付/退款/分账/提现/Webhook/Airwallex、M0 冻结文件、PRD v2.2、M1-A.2 Payment Migration。
> 依据：创始人 MVP-02.1 阶段三正式开发授权。
> 批准日期：2026-11-22。

---

## 〇、五项正式决策（创始人已批准，作为实施约束）

| # | 决策项 | 已批准结论 |
| --- | --- | --- |
| 1 | 对象完整性 | **MinIO Bucket Versioning + 不可变对象 Key**；扫描指定对象版本，扫描通过后服务端复制到 final 对象；下载只读 final 版本 |
| 2 | 下载授权 | 商户端必须验证 **Tenant + Membership + 商品关联**；未来买家下载需独立订单交付权益授权，**本轮不开发买家订单授权** |
| 3 | 存量文件 | 无真实扫描记录的历史文件**默认隔离、禁止下载**，必须重新扫描后才恢复；本地测试文件可重新上传；不得删除正式业务数据绕过迁移 |
| 4 | skipped | **禁止下载、禁止进入 available、禁止作为可售商品文件**；skipped 永不等同 clean |
| 5 | 扫描鉴权 | 优先**内部 BullMQ Worker 直写结果**（服务内部），**不开放公网扫描结果回调端点** |

---

## 一、技术可行性实测（阶段三启动前）

在真实 MinIO（本地 dev 容器）上实测，结论：**VersionId 读取/复制/校验可靠实现**，满足"无法可靠实现则暂停"的前置条件。

| 验证项 | 实测结果 |
| --- | --- |
| 启用 Bucket Versioning | `PutBucketVersioning` → `GetBucketVersioning.Status = Enabled` ✅ |
| 上传取 VersionId | PutObject 返回独立 VersionId；同 key 覆盖产生**不同** VersionId ✅ |
| 按 VersionId 读旧版本 | 覆盖后按旧 VersionId 读取，字节 = 原始上传字节（SHA-256 一致）✅ |
| 指定版本复制 | `CopyObject(CopySource=bucket/key?versionId=v1)` 成功，final 得到独立 VersionId ✅ |
| 扫描对象 = 下载对象 | final 字节 SHA-256 = 被扫描的 v1、**≠** 被覆盖的 v2 ✅ |

> 因此采用决策 1 的 Versioning + 不可变 Key 方案，不使用"仅校验 object key"的弱化方案。

---

## 二、双状态模型（批准版）

两个正交维度，分开存储、分开演进：

| 文件状态 `status` | 含义 |
| --- | --- |
| `pending` | 上传意图已建，字节未确认 |
| `quarantined` | 字节已确认、SHA-256 已校验，**隔离中等待扫描**；扫描异常保持此态 |
| `scanning` | 扫描任务执行中 |
| `available` | 真实扫描 clean + final 对象完整性验证通过，**唯一可下载状态** |
| `blocked` | infected / skipped / 被禁止放行的终态 |
| `failed` | 上传校验失败/对象完整性失败 |

| 扫描状态 `scan_status` | 含义 |
| --- | --- |
| `pending` | 未扫描（含所有存量文件） |
| `scanning` | 扫描中 |
| `clean` | 真实 ClamAV 扫描通过 |
| `infected` | 检出病毒（EICAR 等）→ 必须进入 `blocked` |
| `error` | 扫描服务异常/超时（**失败关闭**，保持隔离） |
| `skipped` | 跳过扫描 → 必须进入 `blocked`，永不等同 clean |

**核心不变式**：`可下载 ⟺ status='available' ∧ scan_status='clean' ∧ final 对象已验证`。
`skipped`/`pending`/`error`/`infected` 与任何 blocked/failed/quarantined 一律不可下载。

---

## 三、对象完整性与竞争条件（决策 1 落地）

**对象键约定**：
- incoming（临时、可覆盖）：`tenants/{tenantId}/incoming/{fileId}/attempt-{N}.{ext}`
- final（不可变、唯一可下载）：`tenants/{tenantId}/final/{fileId}.{ext}`

**流程**：
1. `createUploadIntent`：服务端生成 fileId + attempt 号 + incoming key，返回 presigned PUT（TTL 15min）；
2. 浏览器 PUT 到 incoming key（**浏览器永不获得 final 写权限**）；
3. `confirmUpload`：服务端 HEAD incoming 取 VersionId → GET 字节算 SHA-256（完整性，非扫描）→ 校验 size/content-type → 置 `quarantined/pending`，记录 incoming VersionId + 期望 SHA-256/size → 入队扫描；
4. Worker：按 **incoming VersionId** 读取字节（不受后续覆盖影响）→ SHA-256 与期望比对（不一致=error 失败关闭）→ ClamAV 扫描；
5. clean：从**指定 incoming 版本**复制到 final key → 取 final VersionId → GET final 验证 SHA-256/size 与期望一致 → 服务端置 `available/clean` + final key/version/sha/size + 扫描元数据；
6. 下载：仅用 final key + final VersionId 生成 presigned GET。

**覆盖风险处理**：incoming PUT URL 到期（15min）后失效；即便在有效期内被覆盖产生新版本，扫描/复制始终绑定原 VersionId，final 内容为被扫描版本；final key 由服务端 CopyObject 独占写入，浏览器无写权限。

---

## 四、下载授权（决策 2 落地）

唯一后端入口 `getDownloadUrl`，全部条件 AND 满足才签发 presigned GET：
1. SessionGuard：Session 有效 + Membership 有效 + tenant_id 服务端派生（不信任客户端）；
2. 文件归属：`file_object.tenant_id = auth.tenantId`（RLS）；
3. 商品关联：该文件被本租户**至少一条 product** 的 cover_file_id / digital_file_id 引用（显式 JOIN 校验）；
4. `status='available'`；
5. `scan_status='clean'`；
6. final object key + final VersionId 存在。

任一不满足 → 不生成 URL。本轮**不实现买家订单权益下载**。

---

## 五、扫描执行（决策 5 + ClamAV）

- 基础设施：Docker `clamav/clamav`，clamd TCP 3310；compose 补 minio/clamav 服务；
- Worker 复用现有 BullMQ 基础设施，新增 `file-scan` 队列处理器；
- 结果**由内部 Worker 持 DB 凭证直写**（无公网回调端点，天然防伪造）；
- ClamAV 返回码分类：`OK`→clean、`FOUND`→infected、`ERROR/timeout`→error（失败关闭）；
- 记录：扫描时间、引擎版本、病毒库版本、结果、病毒名（infected）；
- 幂等 + 防旧任务覆盖：以 `job_id` 唯一键 + `WHERE file_id AND upload_attempt AND incoming_version_id` 三重匹配更新；attempt/version 不匹配则丢弃结果；
- 超时/重试：队列有限重试，最终失败保持隔离；Worker 队列成功 ≠ 文件安全（以 DB 最终状态为准）。

---

## 六、状态流转图（批准版）

```
create intent ──> pending
        │ presigned PUT + confirm(SHA-256 ok)
        ▼
   quarantined (scan=pending) ──enqueue──> scanning
        │                                    │
        │                    clean+final校验ok│  infected/skipped  error/timeout/完整性失败
        │                                    ▼                    ▼
        │                            available/clean          blocked/infected|skipped   quarantined/error|failed
        ▼                                    │
   (重扫入口) <───────────────────────────────┘
```
- 只有 `available/clean` 且 final 校验通过进入可下载集合。
- infected/skipped → blocked；error/超时/完整性失败 → 保持 quarantined 或 failed。绝不落到 available。

---

## 七、存量文件处理（决策 3 落地）

独立 Migration `0005_file_scan_security.sql`：
- 扩展 status 枚举（加 blocked）+ scan_status 枚举（加 scanning/infected/error/skipped）；
- 新增 final/incoming version、final sha/size、attempt、扫描元数据列；
- 新增 `scan_result` 幂等审计表；
- **存量处置**：所有 `status='available'` 但无真实扫描记录者 → `status='quarantined'`, `scan_status='pending'`, final 字段清空（禁止下载）；
- **回滚** `0005_...down.sql`：删除新增列/表、收紧枚举；**回滚不得恢复未扫描文件的 available 下载权限**（回滚脚本不改写存量隔离结果）。

---

## 八、实施清单（阶段三本轮执行）

- [x] 技术可行性实测（Versioning/Copy/校验）
- [ ] 设计文档批准版 + 独立提交（本任务）
- [ ] Migration 0005 + down（状态机 + 扫描记录 + 存量隔离）
- [ ] FileService：incoming/final 双键、confirm 转隔离、入队、下载双检、商品关联校验、assertAttachable 双检
- [ ] Worker：`file-scan` 队列 + clamd 客户端 + clean/infected/error + 幂等 + 版本绑定
- [ ] compose 补 minio/clamav；API 新增 BullMQ producer
- [ ] 前端扫描状态展示（pending/scanning/clean/blocked/infected/error/skipped）
- [ ] 15 项真实集成测试（真实 PG + MinIO + ClamAV + BullMQ，含 EICAR，禁止 Mock）
- [ ] typecheck/lint/test/build/verify-baseline + 浏览器验收
- [ ] 独立 Commit + Tag `v0.3.1-mvp021-file-security`（不 push / 不配 remote）

---

> 本文件为阶段三实施基线，反映创始人已批准的五项决策。所有安全规则不得弱化。
