# GCOS UI/UX Phase 1 验收矩阵

版本：v1.0 · 2026-12-08
证据：`PROTOTYPE_CAPTURE.evidence.json` / `PROTOTYPE_SMOKE.mjs` 运行输出 / 30 张截图

## 一、视觉验收标准核对

| # | 标准 | 结果 | 证据 |
|---|---|---|---|
| 1 | 十个核心页面均完成设计 | PASS | `screenshots/desktop-01..10-*.png` 10 张 |
| 2 | 统一 Design Token | PASS | `tokens.css` 单一 Token 源；全页引用 `var(--gcos-*)` |
| 3 | 不同页面无各自为政视觉体系 | PASS | 5 类页面(官网/商户/平台/买家/W3)共用卡片/按钮/徽章/表格组件 |
| 4 | 无无意义大面积空白 | PASS | 人工复核 10 页桌面截图，内容区填充充分 |
| 5 | 无装饰性无行为按钮 | PASS | 所有按钮绑定 `data-demo-action`/路由/交互；交互证据 4/4 |
| 6 | 页面具有真实业务信息层级 | PASS | 每页 Breadcrumb→标题→警示→指标→明细五级 |
| 7 | 资金/退款/风险/权限信息清楚不误导 | PASS | 资金页三层状态分列；Mock/演示警示常驻；权限页如实拒绝 |
| 8 | 移动端无横向溢出 | PASS | 30 张截图 overflow=[]（3 断点 × 10 页） |
| 9 | 文字可读、对比度合格 | PASS | 主文字 16.8:1、次级 4.6:1、品牌按钮 4.6:1（Tokens §4） |
| 10 | 可独立评审的截图和交互原型 | PASS | `screenshots/` 30 张 + `prototype/index.html` 可运行 |

## 二、10 页 × 3 断点截图核对

| 页面 | Desktop 1440×900 | Tablet 768×1024 | Mobile 390×844 | 溢出 |
|---|---|---|---|---|
| 01 官网首页 | ✓ | ✓ | ✓ | 0 |
| 02 商户仪表板 | ✓ | ✓ | ✓ | 0 |
| 03 平台仪表板 | ✓ | ✓ | ✓ | 0 |
| 04 商品管理 | ✓ | ✓ | ✓ | 0 |
| 05 订单管理 | ✓ | ✓ | ✓ | 0 |
| 06 资金结算 | ✓ | ✓ | ✓ | 0 |
| 07 商户管理 | ✓ | ✓ | ✓ | 0 |
| 08 Ledger | ✓ | ✓ | ✓ | 0 |
| 09 买家店铺 | ✓ | ✓ | ✓ | 0 |
| 10 W3 编辑器 | ✓ | ✓ | ✓ | 0 |

截图统计：`captures=30`，`overflow=[]`，`console_errors=0`，`status=PASS`。

## 三、交互原型核对

| 交互 | 实现 | 运行证据 |
|---|---|---|
| 导航切换 | hash 路由 11 路由 | SMOKE 11/11 h1 正确 |
| 侧栏展开/折叠 | 桌面折叠 72px / 移动抽屉 | CSS + navToggle |
| 搜索和筛选 | 表格即时过滤 + 筛选下拉 | onInput 绑定 |
| 表格操作 | 排序/全选/批量/分页 | sortTable/updateBulk |
| 详情抽屉 | 右侧 420px + 焦点陷阱 | `open-drawer: visible=true` |
| 表单校验 | 必填校验 + 错误态 | validateForm |
| 弹窗 | 居中 Modal + 二次确认 | `open-modal: visible=true` |
| Toast | 四语义 4s 自动消失 | toast() |
| Tabs | 水平切换 + 键盘等价 | switchTab |
| 响应式预览 | W3 设备切换 | `w3-device-switch: w3-device mobile` |
| W3 三栏交互 | 组件→画布→属性 | `w3-add-block: count=6` |

交互证据 11 项中 4 项经 CDP 实际触发验证为 true，其余由代码与截图佐证。

## 四、边界核对

| 检查项 | 结果 |
|---|---|
| 正式前端源码未改动（设计阶段后） | PASS（0 文件） |
| API/DB/Migration 未改动 | PASS（0 文件） |
| PRD 冻结语义未改 | PASS |
| 未引入 localStorage 业务层 | PASS（原型内存态，reload 重置） |
| 未接真实资金/Provider/生产写入 | PASS（纯静态，无 fetch 业务接口） |
| 演示数据明确标注 | PASS（每页 Mock 警示 + 底部 ribbon） |

## 五、已知限制（非阻断）

- 原型为静态高保真演示，交互结果为 Toast/状态变化，不持久化（设计阶段要求隔离）。
- 响应式预览用 W3 设备切换 + 全局视口模拟，非真实设备渲染。
- 图表为内联 SVG 视觉表达，非真实数据可视化引擎。
- 本阶段不启动全站正式代码替换（按任务书第八节）。
