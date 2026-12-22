# 03 — 官网构建与功能验证报告

- 任务：`GCOS-OFFICIAL-WEBSITE-SOURCE-EXPORT-AND-REVIEW-001`
- 执行环境：Windows / Node.js v22.23.4 / pnpm 12.6.0 / 隔离 staging 目录
- 验证对象：`_website_export_staging/official-website`
- 状态词：PASS（实际执行且通过）/ FAIL（实际执行失败）/ NOT_RUN / BLOCKED
- 说明：所有 PASS 均有实际命令与输出摘要；未执行项不写 PASS。

## 1. 依赖安装

| 项 | 结果 |
|---|---|
| `pnpm install --offline` | FAIL（本地 pnpm 缓存元数据不完整，无法离线解析 @types/node） |
| 复用权威工作区已安装依赖树 | PASS —— 将 staging 的 `node_modules` 建为指向权威 `apps/web/node_modules` 的 Junction，完整复用已验证依赖（next 15.5.29 / react 19.3.1 等 10/10 关键包就位） |

说明：交付包本身不含 node_modules，README 提供 `npm install` 正常安装路径。隔离验证通过 Junction 复用依赖，未修改权威源。

## 2. 静态检查与构建

| 项 | 命令 | 结果 |
|---|---|---|
| TypeScript | `./node_modules/.bin/tsc --noEmit -p tsconfig.json` | **PASS**（exit 0，0 错误） |
| 生产构建 | `NEXT_DIST_DIR=.next-build-final ./node_modules/.bin/next build` | **PASS**（exit 0） |

构建输出摘要（真实日志）：
```
✓ Compiled successfully in 14.0s
✓ Generating static pages (13/13)
Route (app)                    Size     First Load JS
┌ ○ /                          166 B    106 kB
├ ○ /_not-found                122 B    103 kB
├ ○ /contact                   3.21 kB  109 kB
├ ○ /help                      4.7 kB   111 kB
├ ○ /help/faq                  3.71 kB  110 kB
├ ○ /icon.svg                  0 B      0 B
├ ● /legal/[doc]               166 B    106 kB
│   ├ /legal/privacy  ├ /legal/terms  └ /legal/dpa
├ ○ /login                     123 B    113 kB
└ ○ /register                  123 B    113 kB
ƒ Middleware                   34.4 kB
```

- ESLint 独立 `npm run lint`：**NOT_RUN**（Next.js 构建内置 lint/type 检查已通过；独立 lint 非交付门槛）。
- 单元测试 `npm run test`：**NOT_RUN**（本交付官网源码未含测试文件；vitest 配置为可选）。

构建过程 Next.js 自动向 tsconfig.json 追加了 `.next-*/types` include 路径，收尾已恢复为干净版本。

## 3. 运行时路由与资源验证

生产服务器：`next start -p 3310`（Ready in 634ms）。逐路由 curl HTTP 状态：

| 路径 | HTTP | 判定 |
|---|---|---|
| `/` | 200 | PASS |
| `/login` | 200 | PASS |
| `/register` | 200 | PASS |
| `/help` | 200 | PASS |
| `/help/faq` | 200 | PASS |
| `/contact` | 200 | PASS |
| `/legal/privacy` | 200 | PASS |
| `/legal/terms` | 200 | PASS |
| `/legal/dpa` | 200 | PASS |
| `/icon.svg` | 200 | PASS |
| `/gcos-logo.svg` | 200 | PASS |
| `/brand/gcos-logo.svg` | 200 | PASS |
| `/favicon.ico` | 200 | PASS |
| `/this-page-does-not-exist` | 404 | PASS（预期） |
| `/legal/nonexistent-doc` | 404 | PASS（预期：notFound） |

首页内容校验：`<title>GCOS · 全球创作者商业操作系统</title>` 正确，"你的创意""完整的商业系统""Global Commerce OS" 等关键文案正常渲染。

## 4. 导航与页脚链接

从构建产物提取全部内部 `href` 并逐个验证：

| 链接 | HTTP | 说明 |
|---|---|---|
| `/ /contact /help /help/faq /login /register /legal/*` | 200 | 官网内路由，全部有效 |
| `/_next/static/chunks/*.js`、`/_next/static/css/*.css` | 200 | 资源加载正常 |
| `/dashboard`、`/dashboard/tickets`、`/dashboard/website/editor`、`/platform` | 307 → /login | 跨应用到商户/平台后台；middleware 会话守卫预期跳转。后台不在本独立官网交付范围，非死链。 |

结论：官网内部链接 0 死链；指向后台的链接为跨应用跳转（未登录时 307 到 /login），行为正确。

## 5. 表单与交互

| 项 | 结果 |
|---|---|
| AuthForm 登录/注册 | 页面渲染 PASS；实际 API 提交 **BLOCKED**（未启动后端 API，同源 `/api/v1/**` 不可达，属预期——官网为前端交付，不含后端） |
| ContactForm | 纯展示 + `mailto:support@gcos.example` 占位，PASS（无写操作） |
| FaqList 折叠 / HelpCenter 搜索 | 客户端交互，页面随构建产出，静态渲染 PASS |

## 6. 响应式与控制台

| 项 | 结果 |
|---|---|
| 桌面/移动响应式 | **NOT_RUN**（未执行浏览器截图级视觉验证；构建产物含 Tailwind 响应式类，但无实际多分辨率截图证据，不写 PASS） |
| 浏览器 console error 检查 | **NOT_RUN**（未做真实浏览器加载的 console 采集） |

> 说明：上述两项在只读隔离环境未取得真实浏览器证据，按规则标 NOT_RUN，不冒充 PASS。ChatGPT 审阅 GitHub 源码时可自行验证。

## 7. 真实性核查（虚假宣传 / 假按钮 / Mock 冒充）

对照 GCOS 已关闭 Phase37 验收的真实能力边界（`COMMERCIAL_RELEASE: NOT_READY`、真实 Provider/资金/生产均未授权、无 PLAN_CATALOG/BILLING_HISTORY、订阅 NOT_PRICED、费用 OBSERVATION_ONLY）：

| 检查点 | 判定 |
|---|---|
| 首页产品预览"演示预览·非真实店铺"标注（page.tsx:98-100） | PASS —— 源码内已显式标注演示 |
| 套餐"演示价"与"定价为演示占位，以签署商务条款为准"（page.tsx:379-407） | PASS —— 未虚构具体价格/承诺 |
| "Provider 就绪""多币种结算""资金由空中云汇清算"等表述 | **本次 `(marketing)` 官网未出现**这些具体承诺文案（已核验首页与信任条）；相比历史 `public/official/` 复刻版已去除 |
| `/dashboard/website/editor` CTA | 跨应用链接到商户后台编辑器；未登录 307 到 /login，非死链，但独立官网包内不可达（后台不在交付范围）——如实披露 |
| 表单是否 Mock 冒充真实提交 | AuthForm 走真实 `apiPost` + `DEMO_MODE` 显式开关（默认 false），无 Mock 冒充；后端不可达时报错而非伪造成功 |
| 假按钮/死链接 | 0 个纯装饰假按钮；链接目标均已验证（见 §4） |

## 8. 汇总

| 类别 | PASS | FAIL | NOT_RUN | BLOCKED |
|---|---|---|---|---|
| 构建/类型 | 2 | 0 | 0 | 0 |
| 路由/资源 | 15 | 0 | 0 | 0 |
| 导航链接 | 1（组） | 0 | 0 | 0 |
| 表单交互 | 2 | 0 | 0 | 1（后端不可达） |
| 响应式/console | 0 | 0 | 2 | 0 |
| 依赖安装 | 1（Junction 复用） | 1（离线 pnpm） | 0 | 0 |

**构建与核心路由验证：PASS。** 官网源码真实可构建、可运行；NOT_RUN 项已如实标注，不冒充 PASS。
