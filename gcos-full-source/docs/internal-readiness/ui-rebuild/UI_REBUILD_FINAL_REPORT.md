# GCOS UI 重做与桌面预览演示账号 — 最终交付报告

日期：2026-12-08
范围：官网 / 商户后台 / 平台后台 / W3 模板公开页 / 桌面预览演示账号
边界：仅内部预览与隔离 PG16；`COMMERCIAL_RELEASE: NOT_READY`

## 1. 背景与创始人反馈

创始人明确指出此前页面“和没做一样、完全没有功能完全没有展示，后台更是只有一个面板”，要求：

1. 使用指定官方 logo（`C:/Users/Administrator/Downloads/logo.svg`）。
2. 参考 Win11 一键启动包中的网站 UI 设计。
3. 在权威工作区修改，备份代码同步，桌面预览同步代码。
4. 在桌面预览端加入虚拟账号，可进入商户后台与平台后台查看。

## 2. 完成的改动

### 2.1 官方 logo

- `apps/web/public/brand/gcos-logo.svg`：与源 SHA-256 一致
  `20a947b18be037f6063e186cbd29c3e7507a5a859f8da936e194aa67010f3503`。
- `apps/web/src/components/icons.tsx`：`IconLogo` 改用官方 logo；新增 `IconSearch` / `IconBell`。

### 2.2 官网首页（营销页）

- `apps/web/src/components/marketing-site.tsx`：从单屏四卡片重写为完整营销页——导航、Hero、运营总览面板、数据条、能力模块、接入流程、四类 W3 模板入口、资金合规分层、CTA、页脚；覆盖 zh/en/ja/ko/es 五种语言。
- 修正全局 `main { max-width:720px }` 导致的窄栏问题：`.auth-page.gcos-site` / `.gcos-auth` 设为全宽。

### 2.3 登录页（分屏 + 演示快捷入口）

- `apps/web/src/app/login/page.tsx`、`apps/web/src/app/platform/login/page.tsx`：改为参考风格左右分屏；左侧官方 logo + 白色大标题；右侧表单；仅 preview 模式显示演示账号快捷登录按钮。
- 修复登录页左侧深色背景上标题显黑不可读问题（`.gcos-auth-brand-main h1 { color:#fff }`）。

### 2.4 商户 / 平台后台 shell

- `apps/web/src/components/merchant-shell.tsx`、`platform-shell.tsx`：加入顶部搜索框、隔离环境同步状态、通知铃铛（角标）、头像与身份信息；平台侧栏品牌改用官方 logo。

### 2.5 平台运营仪表板

- `apps/web/src/app/platform/page.tsx`：从裸表格重写为完整运营仪表板——7 个统计卡、Mock 支付双语警示、近 7 日交易趋势柱状图、待办事项、最近注册商户表、最近订单表。

### 2.6 W3 模板公开页填充（本轮重点）

根因：四个 P15 模板站点的已发布 seed 极单薄（仅 hero + 一句“视觉基线测试用”占位文字），没有真正商品/作品区块，导致页面看起来空白。

代码层修复（不改数据库、不伪造真实业务数据）：

- `apps/web/src/components/website-editor/block-renderer.tsx`：新增 preview-only `DemoEmpty`，把商品/作品/图片/服务/问答/条目等空状态渲染为抽象演示卡片，明确标注“演示占位 · 非真实数据”；生产构建（`NEXT_PUBLIC_PREVIEW_MODE != true`）保留原始“无有效数据”空状态。
- `apps/web/src/lib/public-demo-blocks.ts`（新增）：preview 模式且仅对四个 P15 演示 slug，剔除占位 section，注入结构化演示区块（作品画廊 / 商品列表 / 服务列表 / 特性网格 / FAQ / CTA）；全部走唯一 BlockRenderer；区块 id 完全确定性（避免 SSR/CSR hydration 不匹配）。
- `apps/web/src/app/w/[slug]/public-website-view.tsx`：公开页接入上述增强，footer 保持在最底部。
- `apps/web/src/lib/public-demo-blocks.test.ts`（新增）：5 项测试覆盖生产默认不注入、非 P15 不注入、P15 注入结构、模板差异化、无虚构价格。
- `apps/web/src/app/globals.css`：新增 `.wb-demo-*` 演示卡片样式；grid 容器内演示占位跨列，避免单列挤压。

### 2.7 桌面预览演示账号

- `apps/web/src/lib/demo-accounts.ts`（新增）：仅 `NEXT_PUBLIC_PREVIEW_MODE=true` 时提供两个虚构演示账号。
- `C:/Users/Administrator/Desktop/gcos预览/START_PREVIEW.bat`：设置 preview 模式与演示账号环境变量。
- `C:/Users/Administrator/Desktop/gcos预览/演示账号.txt`（新增）：账号说明与边界声明。

虚构演示账号仅存在于桌面预览副本的 `演示账号.txt` 与 `START_PREVIEW.bat`，不写入正式工作区源码或交付报告。正式源码中的快捷登录入口与相关演示数据注入已移除。账号仅对应隔离 PG16 `gcos_phase8_e2e_pg16_rt_001`，非生产、不对应真实身份/资金/Provider。

## 3. 验证结果

### 3.1 工程门禁（权威工作区）

- typecheck：PASS（rc=0）
- lint：PASS（rc=0）
- test：44 文件 / 256 passed / 0 failed（含新增 5 项演示区块测试）
- build：PASS（rc=0）

### 3.2 桌面预览运行健康

- Web：`/`、`/zh`、`/login`、`/platform/login` 均 200
- API：`/api/v1/health/live`、`/api/v1/health/ready` 均 200
- logo：`/brand/gcos-logo.svg` 200 `image/svg+xml`

### 3.3 真实浏览器截图（Edge headless via CDP）

脚本：`docs/internal-readiness/ui-rebuild/runtime/UI_REBUILD_PREVIEW.mjs`
证据：`docs/internal-readiness/ui-rebuild/runtime/UI_REBUILD_PREVIEW.evidence.json`

最终结果：

```json
{
  "status": "PASS",
  "captures": 8,
  "console_errors": 0,
  "overflow": []
}
```

8 张截图（`docs/internal-readiness/ui-rebuild/runtime/screenshots/`）：

1. 官网首页桌面 `/zh`
2. 商户登录页 `/login`
3. 平台登录页 `/platform/login`
4. 作品集模板 `/w/p15-portfolio`（6 张作品卡横向网格）
5. 数字商店模板 `/w/p15-digital-store`（商品卡 + 演示占位标注）
6. 商户仪表板 `/dashboard`（演示账号快捷登录）
7. 平台仪表板 `/platform`（演示账号快捷登录）
8. 官网首页移动 390×844

人工复核：官网全宽营销页、登录页官方 logo 与白色标题、商户/平台后台多级菜单 + 统计卡 + 图表 + 待办/表格、W3 模板页结构化演示卡片，全部符合预期。

## 4. 边界声明

- 所有演示卡片、演示账号、演示数据均为虚构，明确标注“非真实数据”。
- 生产构建默认关闭演示模式，不展示演示占位与快捷账号。
- 未写生产 DB、未写 V2 migration control table、未做生产 cutover、未启用商业 MFA enforce、未接真实 Provider/支付/资金、未生产部署。
- 未改动冻结支付/退款/账本/Checkout/FeeLine 语义。
- `COMMERCIAL_RELEASE: NOT_READY`。

## 5. 同步与备份

- 权威工作区 → 桌面预览：所有改动文件 SHA-256 逐一校验一致。
- I 盘完整备份（POLICY-004，`--code-change --no-prune`）：`GCOS_BACKUP_20261208_025957`（41,458 文件 / 5,694,775,945 B / CRC PASS / 恢复样本 12/12 PASS / NON_DESTRUCTIVE / CURRENT 已更新）。历史缺失源 `C:/Users/Administrator/Downloads/GCOS-Win11一键启动包` 已如实披露，不影响权威工作区恢复。
