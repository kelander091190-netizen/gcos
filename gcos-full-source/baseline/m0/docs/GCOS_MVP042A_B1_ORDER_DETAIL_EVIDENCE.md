# GCOS MVP-04.2A-B1 · 订单详情页真实数据验收补充证据

> 本轮性质：仅补齐订单详情页的真实浏览器验收证据，**非重新开发、非扩大范围**。
> 全部数据通过正式 API 在本地测试环境真实产生，未直写 DB 伪造 paid 状态，未使用 Mock 数据或静态页面替代。
> 未修改任何生产业务代码、DB Schema/Migration、冻结文件或 Git 历史。

## 1. 开工前检查

| 检查项 | 结果 |
|---|---|
| API 服务 `127.0.0.1:3001` | 在线，`/api/v1/health/live` 返回 ok |
| Web 服务 `127.0.0.1:3000` | 在线，登录页 200 |
| 容器 | Postgres 16 / MinIO / Redis / ClamAV 全部运行，ClamAV `zVERSION` 探活正常 |
| Git HEAD | `0bb091ce299652446e11eb6df0b70a39db4786b8`（=基线，未变） |
| Git Tag | 5 个，与本轮开始前一致 |
| 工作区 | 7 个 tracked 修改 + 前序 untracked 文件，全部为 B1 上轮既有状态，未覆盖、未清理 |
| B1 测试账号 | `b1_ui_verify@example.com`（tenant `01M83DZHC33XYS96ND7Y415DRS`）session 有效 |

### 关键排障发现

上一轮订单页"有数据截图"未取得的**真正根因**并非 Content-Type，而是：**扫描 worker 进程未运行**。
`confirmUpload()` 仅将 ClamAV 扫描任务入 Redis 队列（`bull:gcos-file-scan`），必须由 worker 消费才能把文件从
`quarantined/pending` 推进到 `available/clean`。本轮启动 `apps/worker/dist/main.js` 后队列被正常消费，
文件扫描链路完整可用。本轮同时修正了上传脚本：PUT 预签名 URL 时携带与 intent 完全一致的 `Content-Type: text/plain` header。

## 2. 真实上传合法交付文件（Content-Type 一致）

执行记录（脚本 `b1-upload-file.mjs`，日志 `b1-upload.log`）：

```
COOKIE parsed, gcos_session length= 56
STEP1 create upload-intent
  http= 201 ok= true file= 01M83HX98JP3H4YN019C213N3T ct= text/plain
  upload_headers= {"Content-Type":"text/plain"}
STEP2 PUT presigned with EXACT Content-Type header
  PUT http= 200
STEP3 confirm (sizeBytes/contentType/sha256 all consistent)
  http= 201 ok= true status= quarantined scan= pending
STEP4 poll scan status (worker must be running)
FINAL file status= available scan_status= clean
```

- 文件大小 64 bytes，SHA-256 `3126d56c06de5da1daed1b730d7a375975be88307c29fee33ac2d21400a5d326`（上传内容真实计算）
- 最终状态经商户 API `GET /files/:id` 复核：`status=available, scan_status=clean`，`final_object_key`/`final_version_id` 已就位
- **未**直写数据库设置 available/clean，全部由真实 ClamAV 扫描流程产生

## 3. 真实商品 + 买家订单 + Mock 支付

执行记录（脚本 `b1-make-order.mjs`，日志 `b1-order.log`）：

```
STEP1 GET /store  -> id=01M83E3DAY6AB3FDAHQYV8BK8S slug=b1-studio-2026
STEP2 POST /products -> id=01M83HYCRRF3047C01AQRTM8VJ status=active (digital, 关联上述已扫描文件)
STEP3 POST /public/orders -> orderNo=GC-20261123-C67F1F84 status=pending_payment amount=18800 TWD
STEP4 POST /public/orders/:orderNo/pay -> status=paid paid_at=2026-11-23T06:36:54.987Z
STEP5 GET /orders/:orderNo (商户) -> http=200 ok=true
```

订单真实字段（商户端 API 返回，本轮逐项核对）：

| 字段 | 值 |
|---|---|
| 订单编号 | `GC-20261123-C67F1F84` |
| 订单状态 | `paid`（已支付） |
| 商品名称 | B1 验收数字商品 · 订单详情 |
| 金额 | 18800 minor = TWD 188.00 |
| 买家邮箱 | `b1_buyer_final@example.com` |
| 支付时间 | 2026-11-23T06:36:54.987Z |
| 创建时间 | 2026-11-23T06:36:54.961Z |

- 支付使用正式提供的 **Mock Payment**（`POST /public/orders/:orderNo/pay`，非生产环境启用），未接入真实支付/Airwallex
- 支付成功后服务端真实插入 `delivery_entitlement`（由 `ensureEntitlement` 完成），本轮未手工干预
- 买家 access_token 仅一次明文返回，**未**写入任何报告/文件（遵循敏感信息约束）

## 4. 浏览器验收（真实 Chromium，agent-browser）

| 步骤 | 结果 |
|---|---|
| 商户表单登录 | 成功，跳转 `/dashboard` |
| 商户订单列表 | 显示 `GC-20261123-C67F1F84` / 买家邮箱 / 商品名 / TWD 188.00 / 模拟支付 / 已支付 / 已上架 / 时间，筛选器可用 |
| 订单详情页 | 订单号、状态徽标、买家邮箱、商品快照、商品描述、金额、支付状态全部显示真实值 |
| 刷新订单详情页 | 重新加载同一 URL 后全部字段仍正常显示，无错误、无加载卡死 |
| 费用拆分维度 | API 未返回手续费/平台服务费/抽成/净额，页面明确标注"受控资金分录、不展示未核实数据"——未伪造 |

### 跨 Tenant 隔离（双重验证）

- **API 层**：第二租户 `b1_tenant2@example.com`（tenant `01M83E6GWP76KVAJ5BFMZMZ6QM`）凭证访问
  `GET /orders/GC-20261123-C67F1F84` → **HTTP 404 / `ORDER_NOT_FOUND`**；
  其订单列表为 `[]`，不含 b1 订单。
- **浏览器层**：第二租户登录后直接打开该订单详情 URL → 页面无任何订单号/买家/金额，
  仅显示"← 返回订单列表"与红色 Toast **"Order not found"**，无数据泄露。

## 5. 交付证据清单

执行记录：
- `/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d7a-4b3f50e05000/b1-upload.log`
- `/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d7a-4b3f50e05000/b1-order.log`

浏览器截图（`screenshots/b1/`）：
- `09-orders-list-with-data.png` — 有真实数据的订单列表
- `10-order-detail-with-data.png` — 有数据的订单详情
- `11-order-detail-after-refresh.png` — 刷新后的订单详情
- `12-cross-tenant-denied.png` — 第二租户访问被拒（Order not found）

## 6. 最终 Git 状态

```
HEAD: 0bb091ce299652446e11eb6df0b70a39db4786b8
Tags: v0.2.0-mvp02-store, v0.3.0-mvp02-products-files, v0.3.1-mvp021-file-security,
      v0.4.0-mvp03-orders-delivery, v0.5.0-mvp041-platform-admin
本轮生产代码改动: 0（git diff 与上轮完全一致）
```

工作区改动（全部为 B1 上轮既有状态，本轮未新增/未修改任何源码）：
- modified（7）：`dashboard/orders/[orderNo]/page.tsx`、`dashboard/orders/page.tsx`、`dashboard/page.tsx`、
  `dashboard/products/page.tsx`、`dashboard/store/page.tsx`、`globals.css`、`merchant-shell.tsx`
- untracked：前序报告/取证文档、`merchant-ui.tsx`、`export-csv.ts`、`screenshots/*`（本轮仅在 `screenshots/b1/` 新增 4 张截图）
- **无 commit、无 tag、无 push、无暂存**，前序遗留文件未被清理或覆盖

## 7. 结论

订单详情页的"有数据"真实浏览器验收证据已补齐：真实上传（Content-Type 一致 + ClamAV clean）→ 真实商品 →
真实公开下单 → 正式 Mock 支付 → 商户列表与详情展示 → 刷新保持 → 跨 Tenant 双重拒绝，全链路通过。

上轮交付报告中"订单详情有数据截图未取得"的已知问题，其根因（worker 未运行）已定位并在测试环境解决，
问题描述作废。本轮无生产代码缺陷需要修改，无需变更任何业务实现。

**等待创始人最终验收。**
