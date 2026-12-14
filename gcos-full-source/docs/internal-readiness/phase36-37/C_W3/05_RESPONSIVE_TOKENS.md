# C_W3 05 · 响应式 Tokens 真实参与 Renderer

> 实测：E2E step 7（编辑器三档切换）+ step 11（公开站三档视口，01 调查阶段已截图）。

## 实现链路（真实代码，非静态图）
- `registry.ts`：`RESPONSIVE_TOKEN_KEYS=[align,columns,width,spacing,visible,order]`、`STYLE_TOKEN_KEYS` 白名单；服务端同级校验。
- `render.tsx:251 effectiveProps(block, device)`：合并响应式覆盖，`visible=false` 隐藏；`columns` 在 mobile 收敛≤1、tablet≤2；`positionStyle` 按设备读取有界 x/y。
- `tree.ts:111 updateResponsive` / `:133 updatePosition`：不可变树更新，一次=一条历史。
- `responsive.ts deviceFromViewportWidth`：真视口→设备映射；`PublicSiteResponsive.tsx` 监听 innerWidth。
- `Inspector.tsx` ResponsiveSection：按设备写入真实 props.responsive.<device>。

## 实测证据
- E2E step 7：TopBar 三个设备按钮点击后画布宽度实测 `[1238, 832, 388]`（desktop/tablet/mobile），非仅切 class。
- 公开站三视口（01 调查）：1366/834/390 三档均 `data-w3-mode="public"`、9 类 block 渲染、`horizontalOverflow=false`；截图 SHA256 见 `evidence/report.json`。
- 单测 phase27：`effectiveProps` 覆盖 columns=3→mobile=1、align 覆盖、hidden=true；390px→mobile。最终 82/82。

## 结论
响应式 token 真实进入渲染决策（列数/可见性/对齐/定位），并通过真实浏览器视口切换验证。PASS。
