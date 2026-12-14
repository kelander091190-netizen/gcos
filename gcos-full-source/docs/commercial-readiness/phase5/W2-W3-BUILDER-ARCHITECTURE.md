# W2-W3-BUILDER-ARCHITECTURE

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001`  
Work ID：W-P5-009  
性质：建站引擎架构依赖梳理；本任务不开发 W2/W3。  
既定路线：`W0 → W1 → W3 → W2`。

## 1. 路线定义

| 阶段 | 定义 | 当前要求 |
|---|---|---|
| W0 | 基础建站引擎 | 已作为基础能力存在 |
| W1 | Link-tree 轻量建站 | 作为轻量模式保留 |
| W3 | 高级自由拖拽可视化建站引擎 | 统一高级引擎与模板制作环境 |
| W2 | 基于 W3 的模板式多页面建站 | 不能成为第二套引擎 |

硬约束：W3 和 W2 不允许发展为两套独立建站引擎。W2 网站应能进入 W3 继续自由编辑。

## 2. 统一共享层

W3/W2 必须共用：

- Page Schema
- Block
- Layout
- Style
- Data Binding
- Renderer
- Version
- Release
- Publish

不得分别实现页面模型、渲染器、样式系统、发布链路或版本机制。

## 3. 模块边界

| 模块 | 职责 | 输入 | 输出 | 禁止 |
|---|---|---|---|---|
| Page Schema | 页面结构、区块树、插槽、元数据 | 编辑态文档 | 规范化 PageDoc | 在 W2/W3 各定义一套 |
| Block Registry | Block 类型、属性 schema、默认样式 | 组件注册 | Block descriptor | 模板专用 Block 私有分叉 |
| Layout Engine | 栅格、响应式、容器嵌套 | PageDoc + viewport | LayoutTree | 直接写死页面 HTML |
| Style Engine | 主题 token、组件样式、响应式规则 | Theme + StyleRef | style resolution | 仅 W2 专用样式格式 |
| Data Binding | 店铺、商品、订单、CMS 数据绑定 | binding expression + context | runtime data | 私有数据源协议 |
| Renderer | 编辑态与公开态统一渲染 | PageDoc + resolved data | React/SSR output | W2/W3 两套 renderer |
| Version / Release / Publish | 草稿、版本、发布、回滚 | PageDoc version | release artifact | 绕过发布审核 |
| W3 Editor Adapter | 自由拖拽、画布、模板制作 | shared schema | PageDoc | 定义新页面模型 |
| W2 Template Adapter | 模板选择、变量替换、多页面生成 | template + site settings | PageDoc | 独立 renderer |

## 4. 数据结构建议

### 4.1 PageDoc

```json
{
  "schemaVersion": "page/v1",
  "pageId": "ULID",
  "tenantId": "ULID",
  "siteId": "ULID",
  "slug": "string",
  "title": "string",
  "locale": "zh-CN",
  "blocks": [],
  "layout": {},
  "styleRefs": [],
  "bindings": [],
  "version": 1
}
```

### 4.2 BlockInstance

```json
{
  "blockId": "ULID",
  "type": "hero | product-grid | link-list | form | custom",
  "props": {},
  "children": [],
  "styleRef": "string",
  "bindingRefs": []
}
```

### 4.3 BindingSpec

```json
{
  "bindingId": "ULID",
  "source": "store | product | order | cms | static",
  "query": "string",
  "fallback": {},
  "requiredCapability": "string | null"
}
```

### 4.4 ReleaseArtifact

```json
{
  "releaseId": "ULID",
  "siteId": "ULID",
  "version": 1,
  "pageIds": [],
  "publishedAt": "timestamp",
  "status": "draft | released | rolled_back"
}
```

## 5. W3 与 W2 的关系

- W3 是统一编辑器能力超集：自由拖拽、组件编排、样式编辑、模板保存。
- W2 是 W3 的模板化入口：选择模板、填写变量、生成 PageDoc。
- W2 生成的页面必须能被 W3 打开、编辑和保存。
- W3 保存的模板必须能被 W2 使用，但模板中的动态绑定需声明 capability。

## 6. 开发顺序

1. 固化 Page Schema、Block Registry、Renderer 公共契约。
2. 完成 Version / Release / Publish 的统一发布链。
3. 在 W3 验证自由编辑与模板保存。
4. 在 W2 接入模板选择、变量替换和多页面生成。
5. 验证 W2 → W3 继续编辑、W3 模板 → W2 使用。
6. 最后做 UI 优化与模板市场，不得提前分叉引擎。

## 7. 验收标准

- W2 生成的页面可由 W3 打开且无数据丢失。
- W3 保存的模板可由 W2 创建站点。
- 公开渲染与编辑态渲染使用同一 Renderer。
- 发布、回滚、版本号共用一套链路。
- Data Binding 在 W2/W3 使用同一表达式与权限边界。
- 不存在 W2 专用 Page Schema 或 W3 专用 Publish 流程。

## 8. 风险

- 模板变量快速迭代导致 PageDoc schema 漂移。
- W2 为体验便利复制 Renderer，形成双引擎。
- Data Binding 私有协议导致数据权限绕过。
- 发布链路不一致造成公开页与编辑页不同。

## 9. 本任务边界

本任务只输出架构依赖、模块边界、数据结构建议和开发顺序；不开发 W2/W3，不改现有建站源码，不执行 Migration。
