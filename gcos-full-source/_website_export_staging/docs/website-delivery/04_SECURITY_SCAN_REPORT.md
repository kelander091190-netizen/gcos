# 04 — 安全与隐私扫描报告

- 任务：`GCOS-OFFICIAL-WEBSITE-SOURCE-EXPORT-AND-REVIEW-001`
- 执行人：team-lead（基础版，2026-12-14）；security-lead 独立复核补充中
- 扫描对象：`_website_export_staging/official-website`（37 文件 / 186,564 字节）+ 权威源 `apps/web` 官网相关源码
- 状态词：PASS / FAIL / NOT_RUN / BLOCKED

## 1. 禁止上传项扫描

| 检查 | 命令/方法 | 结果 |
|---|---|---|
| 硬编码密钥/PAT/JWT/私钥 | `grep -rInE "ghp_\|github_pat_\|sk-[A-Za-z0-9]{20}\|-----BEGIN.*PRIVATE KEY\|password=...\|AKIA..."` | **PASS** —— 0 命中 |
| `.env` / `.env.local` 真实配置文件 | `find . -name ".env*"` | **PASS** —— 交付包内仅 `.env.example`（变量名，无真实值） |
| 数据库/Redis/MinIO 连接串 | `grep postgres://\|redis://\|DATABASE_URL` | **PASS** —— 0 命中 |
| 真实用户/商户/订单/支付数据 | 人工审阅源码 | **PASS** —— 官网为静态展示，无数据文件 |
| 身份证件/KYC/KYB | 文件清单审阅 | **PASS** —— 无此类文件 |

**发现的可疑字符串（已判定非秘密）：**
- `components/marketing/ContactForm.tsx:43,128` 的 `support@gcos.example` —— `.example` 为 RFC 2606 保留占位域名，非正式邮箱、非凭据；属产品占位（已登记 WEB-001/WEB-005）。
- `src/lib/api-endpoints.ts` 的 `/auth/*`、`/buyer/*` 等 —— 由 OpenAPI 契约生成的 API 路径常量，非敏感。
- `next.config.mjs` 的 `http://127.0.0.1:3102` —— 本地开发默认上游地址，非生产连接串（已登记 WEB-006）。

## 2. 配置文件处理

- `.env.example`：仅变量名（`WEB_PORT`、`API_UPSTREAM`、`NEXT_PUBLIC_API_BASE`、`NEXT_PUBLIC_DEMO_MODE`、`NEXT_DIST_DIR`），无真实值 → PASS。
- `README.md`：明确"切勿提交真实值"、说明演示模式与 API 代理 → PASS。
- 交付包不含任何 `apps/api` 后端配置、数据库 credential、Provider 密钥 → PASS。

## 3. 静态资源与外部脚本

| 检查 | 结果 |
|---|---|
| `public/official/` 历史静态副本 | **未纳入交付**（非当前官网；含 `data-demo="true"` 与未经确认的 Provider 清算表述，避免公开风险） |
| 外链 script src / 第三方 CDN / tracking | **PASS** —— 官网页面无外部 `<script src>`；仅 next/image 与本地 /public 资源 |
| 字体 | 系统字体栈，无外链字体文件 → PASS |
| debug 代码泄露（console.log 输出敏感信息） | 未发现泄露密钥/数据的 console 输出 → PASS |

## 4. 依赖安全

| 项 | 结果 |
|---|---|
| 依赖清单 | package.json 全部为公开 npm 包（next/react/lucide-react/clsx/tailwind-merge 等），无私有源、无 git+ssh 依赖 → PASS |
| 已知高危版本初判 | Next.js 15.5.29 / React 19.3.1 为较新版本；无已知导致公开仓库即时风险的固定漏洞证据 |
| `npm audit` 依赖漏洞扫描 | **NOT_RUN**（离线隔离环境无 registry 访问；如需可在联网环境补做） |

## 5. Git 历史敏感信息

| 项 | 结果 |
|---|---|
| 权威工作区本地 git 历史 | **NOT_RUN** —— 权威工作区不是 git repo（`git rev-parse` 失败） |
| GitHub 远端 main 历史 | 由 security-lead 复核补充（远端 main = `aeeb3af`，历史含 Phase36/37 交付提交） |

## 6. 结论

- 当前源码包公开安全性：**PASS（无阻断项）** —— 未发现真实秘密、凭据、生产连接串或真实用户数据。
- 待 security-lead 补充：依赖漏洞扫描、GitHub 远端历史敏感信息核查、`public/official` 副本判断。
- 未发现需要凭据轮换或历史清理的项（截至基础版）。

> 提醒：GitHub 目标仓库可能被设为 Public；以上扫描按"公开代码"标准执行。
