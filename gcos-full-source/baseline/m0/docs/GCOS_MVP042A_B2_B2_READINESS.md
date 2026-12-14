# GCOS MVP-04.2A-B2-B2 · Merchant File Management 正式开发任务书

## 0. 创始人授权与基线

本轮已获得创始人批准，允许进入开发。

正式 Git 基线：

- HEAD：`67a357d9ebb8cff7cc526b31f5ab063d94992174`
- Tag：`v0.5.2-mvp042a-b2-b1-order-efficiency`
- 历史 Annotated Tags：7 个，全部必须保留。

本轮目标：

在现有 GCOS 商户后台新增独立的文件管理页面，让商户能够查看文件、扫描状态、商品关联，并执行安全下载与重新扫描。

本轮只允许前端实现。现有后端 API 足够支撑最小版本。

## 一、开发范围

新增页面：

`/dashboard/files`

接入现有 MerchantShell 和商户导航。

### 1. 文件列表

调用：

`GET /files`

展示：

- 文件名
- 文件用途 purpose
- 文件大小
- Content-Type
- status
- scan_status
- 上传时间
- 所属商品数量

要求：

- 按 created_at 倒序展示。
- 使用真实 API 数据，禁止 Mock 数据。
- 不新增后端分页或筛选。
- 可在前端提供轻量搜索和状态筛选。
- 正确处理加载、空数据、请求失败状态。
- 不得把某个文件错误地限制为只能关联一个商品。

### 2. 文件详情

调用：

`GET /files/:id`

使用详情抽屉或弹窗，不必为了详情额外创建复杂路由。

展示：

- 文件 ID
- 文件名
- 文件用途
- 文件大小
- Content-Type
- SHA-256
- upload_attempt
- status
- scan_status
- scan_engine_version
- scan_signature_version
- scan_result_detail
- scanned_at
- incoming_version_id
- final_object_key 是否存在
- final_version_id 是否存在
- final_sha256
- final_size_bytes
- 创建时间、更新时间

注意：

- 可以显示是否存在 final_object_key，不要把完整内部对象路径暴露给普通商户。
- 不显示任何 MinIO 凭据或内部存储访问凭据。
- scan_result_detail 必须安全展示，不能当作 HTML 执行。
- 空值统一显示为合理的占位符。

### 3. 双维度扫描状态展示

必须分别展示 `status` 与 `scan_status`。

不得合并成一个自创状态，也不得仅凭 status 推断扫描结果。

已知实际语义：

- `available + clean`：扫描通过，可申请下载。
- `blocked + infected`：检测到感染，禁止下载。
- `quarantined + error`：扫描错误、超时或完整性验证失败，保持隔离。
- `quarantined + pending`：等待扫描。
- `scanning + scanning`：扫描进行中。
- `pending + pending`：上传流程尚未完成。
- `failed`、`skipped`：当前扫描链路没有写入点，但必须能够安全显示。

对于不在上述组合中的状态：

- 显示原始两个状态值。
- 标记为未知或异常组合。
- 不推断为扫描通过。
- 不允许下载。

复用现有 `scanLabel()`，但如现有标签无法表达双维度语义，可增加纯前端展示映射，不得修改后端状态机。

### 4. 所属商品反查

现有 FileView 不包含商品关联字段。

使用现有接口：

`GET /products?includeArchived=true`

前端通过：

- `cover_file_id`
- `digital_file_id`

反查文件关联商品。

要求：

- 一个文件可能关联多个商品，必须全部展示。
- 显示商品名称和商品状态。
- 归档商品必须明确标注“已归档”。
- 未关联商品显示“未关联商品”。
- 反查失败时显示“关联信息暂不可用”，不得伪装为未关联。
- 只读展示，不提供解除关联、修改关联功能。
- 不得为了方便而新增后端 API。

### 5. 安全下载

调用：

`GET /files/:id/download-url`

前端可以预先根据状态决定是否展示下载按钮，但最终必须以服务端响应为准。

只有同时满足以下条件才显示可下载状态：

- `status === available`
- `scan_status === clean`
- `final_object_key` 存在
- `final_version_id` 存在

服务端返回 `download_url` 后才允许打开下载地址。

要求：

- 处理 `FILE_NOT_DOWNLOADABLE`。
- 不自行拼接 MinIO URL。
- 不构造对象存储地址。
- 不向浏览器提供 final 对象写权限。
- 不绕过后端授权。
- 不缓存长期有效的下载地址。
- 15 分钟有效期由服务端控制。

### 6. 重新扫描

调用：

`POST /files/:id/rescan`

仅以下 status 允许显示重新扫描操作：

- quarantined
- blocked
- failed

禁止对以下状态提供重新扫描按钮：

- pending
- scanning
- available

执行流程：

1. 用户点击重新扫描。
2. 弹出确认提示，说明文件将重新进入扫描流程。
3. 请求发送期间禁用按钮，防止双击和并发提交。
4. 调用现有 rescan API。
5. 使用返回的 FileView 更新页面。
6. 重新读取该文件详情，确认服务端状态。
7. 如果进入扫描过程，进行有限轮询，直到出现终态或达到超时上限。
8. 轮询期间允许用户离开详情页面，不得导致重复提交。
9. 超时后显示“扫描仍在处理中，请稍后刷新”，不能显示扫描成功。
10. 请求失败时展示实际错误，不得静默吞掉。

轮询建议：

- 约 2 秒一次。
- 最长约 60 秒。
- 组件卸载或关闭详情时停止轮询。
- 只读查询，不重复调用 rescan。
- 以服务端返回的 status 和 scan_status 判断结果。

重新扫描后可能出现：

- available + clean
- blocked + infected
- quarantined + error

不得假设重新扫描一定成功。

## 二、禁止范围

本轮严禁：

- 新增或修改 NestJS API。
- 新增或修改数据库 migration。
- 删除文件。
- 解除商品关联。
- 修改文件所属 Tenant。
- 修改扫描结果。
- 手动设置 available 或 clean。
- 直接操作 MinIO 对象。
- 绕过 ClamAV。
- 修改文件扫描 Worker。
- 引入 React Router、Zustand、Tailwind、Recharts 等旧 ZIP 技术栈。
- 修改 M0、PRD v2.2、冻结文件或 M1-A.2。
- 修改支付、Airwallex、资金、退款、分账、结算、提现相关功能。
- 新增第三方依赖，除非发现不可绕过的真实技术阻塞，并先报告等待批准。

## 三、工程要求

保持现有技术栈：

- Next.js 15
- React 19
- App Router
- 现有纯 CSS 设计系统
- NestJS 现有 Files API
- 现有 Session 与 Tenant 安全边界

页面风格：

- 复用 B1 已迁移的商户后台视觉系统。
- 统一深色/浅色主题。
- 统一表格、状态标签、弹窗、Toast。
- 不重新设计整个 MerchantShell。
- 不为了单个页面重构公共组件。

## 四、测试要求

### 自动化测试

至少覆盖：

1. 文件列表正常显示。
2. 空文件列表。
3. 文件列表请求失败。
4. 两个文件关联同一个商品。
5. 一个文件关联多个商品。
6. 已归档商品关联展示。
7. 商品反查失败时的状态。
8. available + clean 下载按钮可用。
9. quarantined + error 不可下载。
10. blocked + infected 不可下载。
11. failed/skipped 不得显示为 clean。
12. rescan 只对允许状态显示。
13. rescan 请求在途按钮禁用。
14. rescan 请求失败处理。
15. 轮询正常终止。
16. 轮询超时处理。
17. 页面关闭后停止轮询。
18. 不存在跨租户文件数据展示。

### 工程门禁

执行：

- typecheck
- lint
- build
- verify:baseline
- 现有适用的自动化测试

不得只运行新增测试后就报告全部通过。

### 浏览器验收

使用真实 Chromium：

1. 商户登录。
2. 进入文件管理页面。
3. 查看文件列表。
4. 打开文件详情。
5. 查看扫描状态。
6. 查看商品关联。
7. 对 available + clean 文件执行安全下载。
8. 对隔离文件执行重新扫描（若测试环境具备条件）。
9. 验证按钮在请求期间禁用。
10. 验证刷新后数据一致。
11. 验证暗色/浅色主题。
12. 使用另一个商户账号验证租户隔离。

MinIO 镜像若仍不可用，必须如实说明下载 E2E 的限制，不得把跳过的测试记为通过。

## 五、Git 与交付规则

本轮只开发和验收：

- 不创建 Commit。
- 不创建 Tag。
- 不 Push。
- 不配置 Remote。
- 不修改历史提交。
- 不清理前序 untracked 文件。

完成后输出：

1. 新增与修改文件清单。
2. 页面实际功能说明。
3. API 调用清单。
4. 双维度状态展示规则。
5. 文件与商品关联实现方式。
6. 安全下载与 rescan 实现说明。
7. 自动化测试结果。
8. 工程门禁结果。
9. Chromium 验收结果。
10. 截图路径。
11. 未完成项和环境限制。
12. Git 最终状态与完整 HEAD。

## 六、完成标准

只有同时满足以下条件，才可报告开发完成：

- 页面使用真实 API。
- 双维度状态展示正确。
- 商品多重关联展示正确。
- 下载始终由服务端授权。
- rescan 不产生重复提交。
- 租户隔离通过。
- 自动化测试通过。
- 工程门禁通过。
- 浏览器验收通过。

完成后停止，等待创始人验收，不得自行提交 Git。
