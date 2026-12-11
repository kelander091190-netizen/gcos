# 04 · 源码代码差异与文件清单

本文件列出 Phase28 全部修改文件清单、新增文件清单、核心修改前后代码差异、文件路径及 SHA256，
以及无法提供完整差异的文件说明。所有 diff 为磁盘真实文件逐字复制。

## 1. 修改文件清单（8 个）
| # | 文件 | 角色 | 有 diff | SHA256（当前） |
|---|---|---|---|---|
| 1 | `apps/web/src/lib/w3/session.ts` | Session/Reducer/快照确认 | 是 | `00088b19cab9f721614c4fc4a4c6a9b543e7bd770b39f4ca528b5416a2bb8185` |
| 2 | `apps/web/src/lib/w3/api.ts` | saveDraft + baseUpdatedAt | 是 | `3b694e91cd8d3222836c99af840c322d7f9ce7c64f960d20a77ff3aa3cf0fca4` |
| 3 | `apps/web/src/components/w3/TopBar.tsx` | 冲突态 UI | 是 | `eed951a97b739a9629c8365ab4ff5de3a008880ea0177d69c767260d47641376` |
| 4 | `apps/api/src/website/website.dto.ts` | UpdateDraftDto.baseUpdatedAt | 是 | `06b9cd46918631a29cf1f3125cc27da939b80441e83702bdbb1e814c26c9e79b` |
| 5 | `apps/api/src/website/website.service.ts` | saveDraft CAS 409 | 是 | `f15db5287a25d4f49190fc5d9620d3361fa73212d18f7241e47c834e5529e511` |
| 6 | `apps/api/src/common/api-error.ts` | DRAFT_VERSION_CONFLICT 错误码 | 是 | `5f3b4855b08f8a88338f358c224650c49bf6396f0eda56afda25d3bd0d08621e` |
| 7 | `apps/api/src/website/website.service.test.ts` | 后端并发集成测试 | 是 | `f6bb5d32dfe860dc242b3ef5e81543a2d211cb3c45807800254dc5015afb41f6` |
| 8 | `apps/web/src/lib/w3/__tests__/phase28-save-reliability.test.ts` | 6 项单测（新增） | 新增文件，无 diff | `398635e57230efe4f515ea49d0c961b3929d137bfae1e74a4167685e1f1f4fdb` |

## 2. 新增文件清单
- 源码测试：`apps/web/src/lib/w3/__tests__/phase28-save-reliability.test.ts`
- 报告/证据（docs/internal-readiness/phase28/）：7 份 PHASE28_*.md、AUDIT_PACKAGE_MANIFEST.md、
  PHASE28_NEW_FILES.md、gen_reports.py、P28_BROWSER_GATE.mjs、P28_API_BUILD.log、P28_WEB_BUILD.log、
  MANIFEST.sha256、before_snapshot/（11）、diff/（7）、audit_logs/（7）、infra/（1）

## 3. 核心修改前后差异（全部 7 份 diff 原文）

### 3.x apps/web/src/lib/w3/session.ts

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_web_src_lib_w3_session.ts.diff`

```diff
--- docs/internal-readiness/phase28/before_snapshot/apps/web/src/lib/w3/session.ts	2026-12-11 20:55:05.733306700 +0800
+++ apps/web/src/lib/w3/session.ts	2026-12-11 20:59:56.271811000 +0800
@@ -50,9 +50,30 @@
   saveState: SaveState;
   savedAt?: string;
   saveError?: EditorError;
-  /** 与最后一次成功保存（或载入）的内容一致则为 false */
+  /** 与最后一次成功保存（或载入）的内容一致则为 false（整体派生值） */
   dirty: boolean;
   savedSnapshot: string;
+  /**
+   * P28-A1: page-level persistence ledgers.
+   * - pageDirty[pageId]: that page has unsaved changes.
+   * - pageSavedSnapshot[pageId]: the exact serialized page we last got a 2xx for.
+   * - themeDirty / themeSavedSnapshot: theme tokens are tracked separately from
+   *   page blocks because the draft API persists them in a different row.
+   * - inFlight: immutable snapshot captured at the moment save() fired; a SAVE_OK
+   *   may only clear dirty for content that exactly matches what the server took.
+   */
+  pageDirty: Record<string, boolean>;
+  pageSavedSnapshot: Record<string, string>;
+  themeDirty: boolean;
+  themeSavedSnapshot: string;
+  inFlight: {
+    pageId: string;
+    pageSnapshot: string;
+    themeSnapshot: string;
+    baseUpdatedAt?: string;
+  } | null;
+  /** updated_at returned by the last successful save, used as the next base version. */
+  pageUpdatedAt: Record<string, string>;
   toasts: Toast[];
   /** 正在进行的页面级操作，用于禁用按钮 */
   pending: string | null;
@@ -84,6 +105,16 @@
   return JSON.stringify({ pages: pages.map((p) => ({ id: p.id, blocks: p.blocks })), theme });
 }
 
+/** P28-A1: serialize exactly one page's blocks (immutable content snapshot). */
+export function serializePage(page: PageDoc): string {
+  return JSON.stringify({ id: page.id, blocks: page.blocks });
+}
+
+/** P28-A1: serialize theme tokens on their own (separate dirty ledger). */
+export function serializeTheme(theme: ThemeTokens): string {
+  return JSON.stringify(theme);
+}
+
 export const initialSessionState: SessionState = {
   status: "loading",
   source: "live",
@@ -100,6 +131,12 @@
   saveState: "clean",
   dirty: false,
   savedSnapshot: serializeDoc([], {}),
+  pageDirty: {},
+  pageSavedSnapshot: {},
+  themeDirty: false,
+  themeSavedSnapshot: serializeTheme({}),
+  inFlight: null,
+  pageUpdatedAt: {},
   toasts: [],
   pending: null,
   locked: [],
@@ -137,8 +174,20 @@
   | { type: "SET_TAB"; tab: LeftTab }
   | { type: "UNDO" }
   | { type: "REDO" }
-  | { type: "SAVE_START" }
+  | {
+      type: "SAVE_START";
+      inFlight: { pageId: string; pageSnapshot: string; themeSnapshot: string; baseUpdatedAt?: string };
+    }
   | { type: "SAVE_OK"; at: string; reason?: "manual" | "auto" }
+  | {
+      type: "SAVE_CONFIRMED";
+      at: string;
+      reason?: "manual" | "auto";
+      pageId: string;
+      committedPageSnapshot: string;
+      committedThemeSnapshot: string;
+      updatedAt?: string;
+    }
   | { type: "SAVE_FAIL"; error: EditorError }
   | { type: "SET_AUTOSAVE"; enabled: boolean }
   | { type: "CONFLICT"; error: EditorError }
@@ -168,18 +217,105 @@
         return page ? Boolean(findNode(page.blocks, id)) : false;
       })
     : [];
+  // P28-A1: recompute page-level ledgers from the NEW state. A page is dirty
+  // iff its current serialization differs from its last-confirmed snapshot.
+  // Pages not touched by this commit keep their existing dirty flag implicitly
+  // because their blocks are unchanged and their snapshot ledger is unchanged.
+  const pageDirty = derivePageDirty(pages, state.pageSavedSnapshot, state.pageDirty);
+  const themeDirty = serializeTheme(theme) !== state.themeSavedSnapshot;
+  const dirty = snapshotStr !== state.savedSnapshot || Object.values(pageDirty).some(Boolean) || themeDirty;
   return {
     ...state,
     pages,
     activePageId,
     theme,
     history: { past: [...state.history.past.slice(-59), prev], future: [] },
-    dirty: snapshotStr !== state.savedSnapshot,
-    saveState: snapshotStr === state.savedSnapshot ? "saved" : "dirty",
+    dirty,
+    pageDirty,
+    themeDirty,
+    saveState: dirty ? "dirty" : "saved",
     selection,
   };
 }
 
+/** P28-A1: derive per-page dirty flags without losing flags for off-screen pages. */
+function derivePageDirty(
+  pages: PageDoc[],
+  saved: Record<string, string>,
+  previous: Record<string, boolean>,
+): Record<string, boolean> {
+  const out: Record<string, boolean> = { ...previous };
+  for (const p of pages) {
+    const baseline = saved[p.id];
+    out[p.id] = baseline === undefined ? Boolean(previous[p.id]) : serializePage(p) !== baseline;
+  }
+  return out;
+}
+
+/**
+ * P28-A1: confirm a save using ONLY the immutable snapshot the server accepted.
+ * If the user edited during the request, current content no longer equals the
+ * committed snapshot, so that page stays dirty and saveState does NOT become
+ * "saved" — the classic stale-200 bug is eliminated.
+ */
+function confirmSave(
+  state: SessionState,
+  at: string,
+  reason?: "manual" | "auto",
+  explicit?: { pageId: string; pageSnapshot: string; themeSnapshot: string; updatedAt?: string },
+): SessionState {
+  const committed = explicit ?? state.inFlight;
+  if (!committed) {
+    // No snapshot to confirm (e.g. legacy dispatch without save()) — keep dirty.
+    return { ...state, saveState: "dirty", saveError: undefined };
+  }
+  const page = state.pages.find((p) => p.id === committed.pageId);
+  const pageSavedSnapshot = { ...state.pageSavedSnapshot, [committed.pageId]: committed.pageSnapshot };
+  const pageUpdatedAt = { ...state.pageUpdatedAt };
+  const committedUpdatedAt = 'updatedAt' in committed ? committed.updatedAt : undefined;
+  if (committedUpdatedAt) pageUpdatedAt[committed.pageId] = committedUpdatedAt;
+
+  // Only clear a page's dirty flag if its CURRENT content still equals what was
+  // committed. Edits made while the request was in flight keep it dirty.
+  const pageDirty = { ...state.pageDirty };
+  if (page) pageDirty[committed.pageId] = serializePage(page) !== committed.pageSnapshot;
+
+  const themeSavedSnapshot = committed.themeSnapshot;
+  const themeDirty = serializeTheme(state.theme) !== themeSavedSnapshot;
+
+  const dirty = Object.values(pageDirty).some(Boolean) || themeDirty;
+  const savedSnapshot = serializeDoc(state.pages, state.theme);
+  return {
+    ...state,
+    // If new edits landed during the save, stay dirty; never claim "saved".
+    saveState: dirty ? "dirty" : "saved",
+    savedAt: dirty ? state.savedAt : at,
+    ...(reason === "auto" && !dirty ? { lastAutoSavedAt: at } : {}),
+    dirty,
+    savedSnapshot,
+    pageDirty,
+    pageSavedSnapshot,
+    themeDirty,
+    themeSavedSnapshot,
+    pageUpdatedAt,
+    inFlight: null,
+    saveError: undefined,
+    toasts: toast(state, {
+      tone: dirty ? "warn" : "success",
+      title: dirty
+        ? "草稿已保存，但期间又有新修改"
+        : actionTitle(reason),
+      detail: dirty
+        ? "刚保存之后你又编辑了内容，这些修改仍未保存。"
+        : `服务端返回时间 ${at}`,
+    }),
+  };
+}
+
+function actionTitle(reason?: "manual" | "auto"): string {
+  return reason === "auto" ? "已自动保存草稿" : "草稿已保存";
+}
+
 function activePage(state: SessionState): PageDoc | undefined {
   return state.pages.find((p) => p.id === state.activePageId);
 }
@@ -198,6 +334,12 @@
     case "LOAD_OK": {
       const pages = action.pages.map((p) => ({ ...p, blocks: ensureIds(p.blocks) }));
       const savedSnapshot = serializeDoc(pages, action.theme);
+      const pageSavedSnapshot: Record<string, string> = {};
+      const pageDirty: Record<string, boolean> = {};
+      for (const p of pages) {
+        pageSavedSnapshot[p.id] = serializePage(p);
+        pageDirty[p.id] = false;
+      }
       return {
         ...state,
         status: "ready",
@@ -212,6 +354,12 @@
         saveState: "clean",
         dirty: false,
         savedSnapshot,
+        pageDirty,
+        pageSavedSnapshot,
+        themeDirty: false,
+        themeSavedSnapshot: serializeTheme(action.theme),
+        inFlight: null,
+        pageUpdatedAt: {},
         loadError: undefined,
         saveError: undefined,
       };
@@ -407,6 +555,9 @@
       if (!prev) return state;
       const current = snapshot(state);
       const snapshotStr = serializeDoc(prev.pages, prev.theme);
+      const pageDirty = derivePageDirty(prev.pages, state.pageSavedSnapshot, state.pageDirty);
+      const themeDirty = serializeTheme(prev.theme) !== state.themeSavedSnapshot;
+      const dirty = snapshotStr !== state.savedSnapshot || Object.values(pageDirty).some(Boolean) || themeDirty;
       return {
         ...state,
         pages: prev.pages,
@@ -414,8 +565,10 @@
         theme: prev.theme,
         history: { past: state.history.past.slice(0, -1), future: [current, ...state.history.future].slice(0, 60) },
         selection: [],
-        dirty: snapshotStr !== state.savedSnapshot,
-        saveState: snapshotStr === state.savedSnapshot ? "saved" : "dirty",
+        dirty,
+        pageDirty,
+        themeDirty,
+        saveState: dirty ? "dirty" : "saved",
       };
     }
 
@@ -424,6 +577,9 @@
       if (!next) return state;
       const current = snapshot(state);
       const snapshotStr = serializeDoc(next.pages, next.theme);
+      const pageDirty = derivePageDirty(next.pages, state.pageSavedSnapshot, state.pageDirty);
+      const themeDirty = serializeTheme(next.theme) !== state.themeSavedSnapshot;
+      const dirty = snapshotStr !== state.savedSnapshot || Object.values(pageDirty).some(Boolean) || themeDirty;
       return {
         ...state,
         pages: next.pages,
@@ -431,35 +587,43 @@
         theme: next.theme,
         history: { past: [...state.history.past, current], future: state.history.future.slice(1) },
         selection: [],
-        dirty: snapshotStr !== state.savedSnapshot,
-        saveState: snapshotStr === state.savedSnapshot ? "saved" : "dirty",
+        dirty,
+        pageDirty,
+        themeDirty,
+        saveState: dirty ? "dirty" : "saved",
       };
     }
 
     case "SAVE_START":
-      return { ...state, saveState: "saving", saveError: undefined };
+      return { ...state, saveState: "saving", saveError: undefined, inFlight: action.inFlight };
 
     case "SAVE_OK":
+      // P28-A1: legacy path — confirm only what was actually in flight.
+      return confirmSave(state, action.at, action.reason);
+
+    case "SAVE_CONFIRMED":
+      // P28-A1: explicit confirmation carrying the exact committed snapshot.
+      return confirmSave(state, action.at, action.reason, {
+        pageId: action.pageId,
+        pageSnapshot: action.committedPageSnapshot,
+        themeSnapshot: action.committedThemeSnapshot,
+        updatedAt: action.updatedAt,
+      });
+
+    case "SAVE_FAIL":
+      // P28-A1: never clear dirty on failure; keep in-flight content dirty.
       return {
         ...state,
-        saveState: "saved",
-        savedAt: action.at,
-        ...(action.reason === "auto" ? { lastAutoSavedAt: action.at } : {}),
-        dirty: false,
-        savedSnapshot: serializeDoc(state.pages, state.theme),
-        saveError: undefined,
-        toasts: toast(state, {
-          tone: "success",
-          title: action.reason === "auto" ? "已自动保存草稿" : "草稿已保存",
-          detail: `服务端返回时间 ${action.at}`,
-        }),
+        saveState: "failed",
+        saveError: action.error,
+        dirty: true,
+        inFlight: null,
       };
 
-    case "SAVE_FAIL":
-      return { ...state, saveState: "failed", saveError: action.error, dirty: true };
-
     case "CONFLICT":
-      return { ...state, saveState: "conflict", saveError: action.error };
+      // P28-A1/A2: a version conflict must never be treated as saved, and the
+      // local edits stay dirty so the user can reload the server version safely.
+      return { ...state, saveState: "conflict", saveError: action.error, dirty: true, inFlight: null };
 
     case "SAVE_STATE":
       return { ...state, saveState: action.state };
@@ -523,6 +687,8 @@
   actions: {
     reload: () => Promise<void>;
     save: (reason?: "manual" | "auto") => Promise<boolean>;
+    /** P28-A2: after a 409 conflict, explicitly reload the server draft version. */
+    reloadServerDraft: (pageId?: string) => Promise<boolean>;
     goPage: (pageId: string) => void;
     insertBlock: (type: string, target?: InsertTarget) => void;
     insertPreset: (presetId: string, target?: InsertTarget) => void;
@@ -708,13 +874,39 @@
       }
       return false;
     }
-    dispatch({ type: "SAVE_START" });
-    const res = await api.saveDraft(page.id, page.blocks, current.theme as Record<string, string>);
+    // P28-A1: capture an IMMUTABLE content snapshot at the exact moment we fire
+    // the request. Deep-clone blocks so later edits cannot mutate what we sent.
+    const committedBlocks = JSON.parse(JSON.stringify(page.blocks)) as typeof page.blocks;
+    const committedTheme = JSON.parse(JSON.stringify(current.theme)) as Record<string, string>;
+    const committedPageSnapshot = JSON.stringify({ id: page.id, blocks: committedBlocks });
+    const committedThemeSnapshot = JSON.stringify(committedTheme);
+    const baseUpdatedAt = current.pageUpdatedAt[page.id];
+
+    // P28-A1: do not launch a second in-flight save for the same page. This
+    // prevents overlapping auto+manual saves from racing on one draft.
+    if (current.inFlight && current.inFlight.pageId === page.id) return false;
+
+    dispatch({
+      type: "SAVE_START",
+      inFlight: {
+        pageId: page.id,
+        pageSnapshot: committedPageSnapshot,
+        themeSnapshot: committedThemeSnapshot,
+        ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
+      },
+    });
+    const res = await api.saveDraft(page.id, committedBlocks, committedTheme, baseUpdatedAt);
     if (res.ok) {
+      const updatedAt =
+        res.data && typeof res.data.updated_at === "string" ? res.data.updated_at : undefined;
       dispatch({
-        type: "SAVE_OK",
+        type: "SAVE_CONFIRMED",
         at: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
         reason,
+        pageId: page.id,
+        committedPageSnapshot,
+        committedThemeSnapshot,
+        ...(updatedAt ? { updatedAt } : {}),
       });
       return true;
     }
@@ -727,6 +919,29 @@
     return false;
   }, []);
 
+  /**
+   * P28-A2: safely reload the authoritative server version after a conflict.
+   * Replaces local pages/theme for the affected page with server data and clears
+   * conflict — the user's unsaved edits are intentionally discarded only after
+   * an explicit call, never automatically.
+   */
+  const reloadServerDraft = React.useCallback(async (pageId?: string) => {
+    const current = stateRef.current;
+    if (!current.site || current.source === "demo") return false;
+    const targetId = pageId ?? current.activePageId;
+    if (!targetId) return false;
+    const res = await api.getPage(targetId);
+    if (!res.ok || !res.data) {
+      dispatch({ type: "TOAST", toast: { tone: "error", title: "重新加载失败", detail: res.ok ? "页面不存在" : res.error.code } });
+      return false;
+    }
+    const fresh = ensureIds(res.data.blocks);
+    dispatch({ type: "PAGE_UPDATED", pageId: targetId, patch: { blocks: fresh } });
+    dispatch({ type: "SAVE_STATE", state: "clean" });
+    dispatch({ type: "TOAST", toast: { tone: "info", title: "已重新加载服务端草稿", detail: "本地未保存修改已被服务端版本替换" } });
+    return true;
+  }, []);
+
   const publish = React.useCallback(async (note?: string) => {
     const current = stateRef.current;
     const page = current.pages.find((p) => p.id === current.activePageId);
@@ -955,6 +1170,7 @@
     () => ({
       reload,
       save,
+      reloadServerDraft,
       goPage,
       insertBlock: (type, target) => {
         const node = buildBlock(type);
@@ -1101,7 +1317,7 @@
       dismissToast: (id) => dispatch({ type: "DISMISS_TOAST", id }),
       setAutoSave: (enabled) => dispatch({ type: "SET_AUTOSAVE", enabled }),
     }),
-    [reload, save, goPage, currentPage, addPage, duplicatePage, movePage, renamePage, deletePage, setHome, publish]
+    [reload, save, reloadServerDraft, goPage, currentPage, addPage, duplicatePage, movePage, renamePage, deletePage, setHome, publish]
   );
 
   return { state, actions, issues };
```

### 3.x apps/web/src/lib/w3/api.ts

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_web_src_lib_w3_api.ts.diff`

```diff
--- docs/internal-readiness/phase28/before_snapshot/apps/web/src/lib/w3/api.ts	2026-12-11 20:55:05.855814400 +0800
+++ apps/web/src/lib/w3/api.ts	2026-12-11 20:57:29.918029300 +0800
@@ -230,13 +230,24 @@
   };
 }
 
+export interface SavedDraftResult {
+  updated_at?: string;
+  [key: string]: unknown;
+}
+
 export async function saveDraft(
   pageId: string,
   blocks: BlockNode[],
   themeTokens: Record<string, string>,
-): Promise<ApiResult<unknown>> {
+  baseUpdatedAt?: string,
+): Promise<ApiResult<SavedDraftResult>> {
   const path = fillPath(API_PATHS.website.website_pages_pageId_draft_patch, { pageId });
-  return apiPatch<unknown>(path, { blocks, themeTokens });
+  // P28-A2: carry the optimistic-concurrency base version when known.
+  return apiPatch<SavedDraftResult>(path, {
+    blocks,
+    themeTokens,
+    ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
+  });
 }
 
 export async function createPage(
```

### 3.x apps/web/src/components/w3/TopBar.tsx

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_web_src_components_w3_TopBar.tsx.diff`

```diff
--- docs/internal-readiness/phase28/before_snapshot/apps/web/src/components/w3/TopBar.tsx	2026-12-11 20:55:05.978337400 +0800
+++ apps/web/src/components/w3/TopBar.tsx	2026-12-11 20:59:09.625045100 +0800
@@ -388,13 +388,24 @@
             保存失败：{state.saveError.code} · {state.saveError.message} · request_id={state.saveError.requestId}
             {state.saveError.retryable ? "（可重试）" : ""}
           </span>
-          <button
-            type="button"
-            onClick={() => void actions.save()}
-            className="ml-auto rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] text-red-700"
-          >
-            重试
-          </button>
+          {state.saveState === "conflict" ? (
+            <button
+              type="button"
+              onClick={() => void actions.reloadServerDraft()}
+              title="用服务端最新版本替换本地草稿（会丢弃本地未保存修改）"
+              className="ml-auto rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] text-red-700"
+            >
+              重新加载服务端版本
+            </button>
+          ) : (
+            <button
+              type="button"
+              onClick={() => void actions.save()}
+              className="ml-auto rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] text-red-700"
+            >
+              重试
+            </button>
+          )}
         </div>
       ) : null}
 
```

### 3.x apps/api/src/website/website.dto.ts

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_api_src_website_website.dto.ts.diff`

```diff
--- docs/internal-readiness/phase28/before_snapshot/apps/api/src/website/website.dto.ts	2026-12-11 20:55:06.562957200 +0800
+++ apps/api/src/website/website.dto.ts	2026-12-11 20:55:23.964379400 +0800
@@ -94,6 +94,18 @@
   @IsOptional()
   @IsObject()
   themeTokens?: Record<string, unknown>;
+
+  /**
+   * P28-A2: optimistic-concurrency guard. When supplied, the server only writes
+   * if the page's current updated_at still matches this value; otherwise it
+   * returns HTTP 409 so a stale session never silently overwrites another one.
+   * Optional for backward compatibility with existing clients.
+   */
+  @ApiPropertyOptional({ description: 'Base updated_at for optimistic concurrency (ISO string)' })
+  @IsOptional()
+  @IsString()
+  @MaxLength(64)
+  baseUpdatedAt?: string;
 }
 
 export class PublishDto {
```

### 3.x apps/api/src/website/website.service.ts

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_api_src_website_website.service.ts.diff`

```diff
--- docs/internal-readiness/phase28/before_snapshot/apps/api/src/website/website.service.ts	2026-12-11 20:55:06.328574100 +0800
+++ apps/api/src/website/website.service.ts	2026-12-11 20:55:37.987380600 +0800
@@ -799,11 +799,37 @@
       );
       if ((page.rowCount ?? 0) === 0) throw this.notFound('saveDraft');
       await this.verifyReferences(client, tenantId, validated);
+
+      // P28-A2: optimistic concurrency. If the caller supplies a base version,
+      // refuse to overwrite a page that another session changed in the meantime.
+      const currentUpdatedAt = new Date(page.rows[0].updated_at as Date).toISOString();
+      if (dto.baseUpdatedAt && dto.baseUpdatedAt !== currentUpdatedAt) {
+        throw new ConflictException(
+          JSON.stringify(
+            apiError(
+              'DRAFT_VERSION_CONFLICT',
+              '草稿已被其他会话修改，请重新加载后再保存',
+              'baseUpdatedAt',
+            ),
+          ),
+        );
+      }
+      // Guard the UPDATE itself so a racing write between the SELECT and UPDATE
+      // cannot slip through (compare-and-swap on updated_at).
       const r = await client.query(
         `UPDATE website_page SET draft_blocks=$3::jsonb, updated_at=now()
-          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
-        [pageId, tenantId, JSON.stringify(validated.blocks)],
+          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL
+            AND ($4::text IS NULL OR updated_at = $4::timestamptz)
+          RETURNING *`,
+        [pageId, tenantId, JSON.stringify(validated.blocks), dto.baseUpdatedAt ?? null],
       );
+      if ((r.rowCount ?? 0) === 0) {
+        throw new ConflictException(
+          JSON.stringify(
+            apiError('DRAFT_VERSION_CONFLICT', '草稿版本冲突，请重新加载后再保存', 'baseUpdatedAt'),
+          ),
+        );
+      }
       // Persist theme tokens into a tenant theme row keyed to the page's website,
       // reusing one theme per website (upsert by (tenant,website) via a lookup).
       await this.upsertTheme(client, tenantId, page.rows[0].website_id as string, theme);
```

### 3.x apps/api/src/common/api-error.ts

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_api_src_common_api-error.ts.diff`

```diff
--- I:/GCOS/GCOS_BACKUP_20261211_141434/source_code/apps/api/src/common/api-error.ts	2026-12-10 00:52:52.488561400 +0800
+++ apps/api/src/common/api-error.ts	2026-12-11 21:04:16.744806500 +0800
@@ -75,6 +75,7 @@
   | 'WEBSITE_LIMIT_REACHED'
   | 'WEBSITE_NOT_FOUND'
   | 'WEBSITE_SLUG_CONFLICT'
+  | 'DRAFT_VERSION_CONFLICT'
   | 'WEBSITE_PAGE_NOT_FOUND'
   | 'WEBSITE_BLOCK_INVALID'
   | 'WEBSITE_THEME_INVALID'
```

### 3.x apps/api/src/website/website.service.test.ts

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_api_src_website_website.service.test.ts.diff`

```diff
--- I:/GCOS/GCOS_BACKUP_20261211_141434/source_code/apps/api/src/website/website.service.test.ts	2026-12-07 05:55:31.060963500 +0800
+++ apps/api/src/website/website.service.test.ts	2026-12-11 21:02:33.233638300 +0800
@@ -170,6 +170,41 @@
     expect(JSON.stringify(vRow.rows[0].blocks)).toContain(prod);
   });
 
+  it('P28-A2: saveDraft with a stale baseUpdatedAt returns 409 CONFLICT and does not overwrite', async () => {
+    const a = await seedTenant('a');
+    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
+    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
+
+    // first save with no base -> succeeds and returns the authoritative updated_at
+    const first = await svc.saveDraft(a.userId, a.tenantId, page.id, {
+      blocks: [{ type: 'divider' }],
+      themeTokens: {},
+    });
+    expect(first.updated_at).toBeDefined();
+
+    // a second session saves using the CURRENT version -> succeeds, bumps updated_at
+    const second = await svc.saveDraft(a.userId, a.tenantId, page.id, {
+      blocks: [{ type: 'text', v: 1, props: { text: 'session-two' } }],
+      themeTokens: {},
+      baseUpdatedAt: first.updated_at,
+    });
+    expect(second.updated_at).toBeDefined();
+
+    // the stale session tries to overwrite using the ORIGINAL version -> 409
+    await expect(
+      svc.saveDraft(a.userId, a.tenantId, page.id, {
+        blocks: [{ type: 'text', v: 1, props: { text: 'stale-overwrite' } }],
+        themeTokens: {},
+        baseUpdatedAt: first.updated_at,
+      }),
+    ).rejects.toMatchObject({ status: 409 });
+
+    // raw DB must still hold session-two's content (no silent overwrite)
+    const row = await admin.query(`SELECT draft_blocks FROM website_page WHERE id=$1`, [page.id]);
+    expect(JSON.stringify(row.rows[0].draft_blocks)).toContain('session-two');
+    expect(JSON.stringify(row.rows[0].draft_blocks)).not.toContain('stale-overwrite');
+  });
+
   it('published version cannot be modified via DB normal update (immutability trigger)', async () => {
     const a = await seedTenant('a');
     const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
```

## 4. 所有相关文件路径及 SHA256

### 4.1 源码与测试
- `apps/web/src/lib/w3/session.ts` — `00088b19cab9f721614c4fc4a4c6a9b543e7bd770b39f4ca528b5416a2bb8185`
- `apps/web/src/lib/w3/api.ts` — `3b694e91cd8d3222836c99af840c322d7f9ce7c64f960d20a77ff3aa3cf0fca4`
- `apps/web/src/lib/w3/types.ts` — `39ae830b8784eefd3ea36d0aacef3c09df58fa0b2a6984ab040810eaf22d5cf4`
- `apps/web/src/components/w3/TopBar.tsx` — `eed951a97b739a9629c8365ab4ff5de3a008880ea0177d69c767260d47641376`
- `apps/web/src/components/w3/Chrome.tsx` — `11b0dc4dbd49c9b66468fcc2d1b6ea84b4c682234d45559c1e99bcd68130b7e7`
- `apps/web/src/components/w3/EditorApp.tsx` — `0608a80b714d3f2faa75fbc5410436552647554efa4de3008569ecb63d7d4b17`
- `apps/api/src/website/website.dto.ts` — `06b9cd46918631a29cf1f3125cc27da939b80441e83702bdbb1e814c26c9e79b`
- `apps/api/src/website/website.service.ts` — `f15db5287a25d4f49190fc5d9620d3361fa73212d18f7241e47c834e5529e511`
- `apps/api/src/website/website.controller.ts` — `e172855cc5cd72c8c3e31eab30c0035a37deafa8c3d96fc268d2642ed83d9146`
- `apps/api/src/common/api-error.ts` — `5f3b4855b08f8a88338f358c224650c49bf6396f0eda56afda25d3bd0d08621e`
- `apps/api/src/website/website.service.test.ts` — `f6bb5d32dfe860dc242b3ef5e81543a2d211cb3c45807800254dc5015afb41f6`
- `apps/web/src/lib/w3/__tests__/phase28-save-reliability.test.ts` — `398635e57230efe4f515ea49d0c961b3929d137bfae1e74a4167685e1f1f4fdb`
- `docs/internal-readiness/phase28/P28_BROWSER_GATE.mjs` — `6599c0616807183ae8bc72731125ccc67011f8b21d7cce16935d102a5bb84ba2`
- `docs/internal-readiness/phase27/runtime/P27_BROWSER.mjs` — `a95e554341ebd00acdfdca97e6085bbc4db3bf79041521db8d2d7dc757b01492`
- `docs/internal-readiness/phase27/runtime/P27_SEED.json` — `4ef25d0c887fa197604b30b07808be6261495dbc92c4ae8ca17a2fbeae1fa5d4`

### 4.2 BEFORE 快照（11 文件）
- `docs/internal-readiness/phase28/before_snapshot/apps/api/src/common/api-error.ts` — `a3f9e4d50878875bbcdb55eb3364c8d28e9a29f7ca9360377b07dced623a485f`
- `docs/internal-readiness/phase28/before_snapshot/apps/api/src/website/website.controller.ts` — `e172855cc5cd72c8c3e31eab30c0035a37deafa8c3d96fc268d2642ed83d9146`
- `docs/internal-readiness/phase28/before_snapshot/apps/api/src/website/website.dto.ts` — `1fe9b6e367de0642340bde630e8e25f6288e3481b5d39ed60585188910487453`
- `docs/internal-readiness/phase28/before_snapshot/apps/api/src/website/website.service.test.ts` — `21019fbba65b36e6e34d87a376adc7a2cad247bd0025cf0b90fa87c1c9401866`
- `docs/internal-readiness/phase28/before_snapshot/apps/api/src/website/website.service.ts` — `97925c8d2ead62cc7ecd5ed6d84ac2e100244981f78cfc9f0e0cae36275fd06d`
- `docs/internal-readiness/phase28/before_snapshot/apps/web/src/components/w3/Chrome.tsx` — `11b0dc4dbd49c9b66468fcc2d1b6ea84b4c682234d45559c1e99bcd68130b7e7`
- `docs/internal-readiness/phase28/before_snapshot/apps/web/src/components/w3/EditorApp.tsx` — `0608a80b714d3f2faa75fbc5410436552647554efa4de3008569ecb63d7d4b17`
- `docs/internal-readiness/phase28/before_snapshot/apps/web/src/components/w3/TopBar.tsx` — `0575eb305f404ffba284c83a640e38db1d64df490671319b62a51d0677c0d9e8`
- `docs/internal-readiness/phase28/before_snapshot/apps/web/src/lib/w3/api.ts` — `2cfcc0aa98f5474e4a7630fdfcae13a2413ce15f2e8d062c0e173a7de039fbbe`
- `docs/internal-readiness/phase28/before_snapshot/apps/web/src/lib/w3/session.ts` — `633876055c1c5f14bcc7361269609d40ab5f872112a1feb805954c21f604880a`
- `docs/internal-readiness/phase28/before_snapshot/apps/web/src/lib/w3/types.ts` — `39ae830b8784eefd3ea36d0aacef3c09df58fa0b2a6984ab040810eaf22d5cf4`

### 4.3 审计日志
- `docs/internal-readiness/phase28/audit_logs/P28_AUDIT_backup-cancellation.log` — `9f610ddd6fb287d21e12709a3019cff920b0b04f3f36ea3161aa15a55a3dd327`
- `docs/internal-readiness/phase28/audit_logs/P28_AUDIT_baseline-ledger.log` — `97f9f8e695d6a2a199b25dda159840f4e328fdac90a0117550308c2f30e5974a`
- `docs/internal-readiness/phase28/audit_logs/P28_AUDIT_blocking_diagnosis.log` — `3a2d90171060a9a7bf7d107878afd4c39b5cc856fdecc33607d45cf8a27b1efa`
- `docs/internal-readiness/phase28/audit_logs/P28_AUDIT_frozen-hashes.log` — `9a24caa09249acb5c0f8989521bd828ba3fabfed503b57d900d17cdc80914001`
- `docs/internal-readiness/phase28/audit_logs/P28_AUDIT_web-lint.log` — `54714b1f9952bdabad01d07e0cf74f5be28e17dff88ccde5e3ed0b8db8a32349`
- `docs/internal-readiness/phase28/audit_logs/P28_AUDIT_web-typecheck.log` — `3d7da51ef8778f930153c98752a166fb7b0965a14ac7606b5f1a8bfd579863eb`
- `docs/internal-readiness/phase28/audit_logs/P28_AUDIT_web-unit-tests.log` — `a09903d224ba86976e45bd0701276485649889b78eda93b8d26c97ef2d0c4f83`
- `docs/internal-readiness/phase28/P28_API_BUILD.log` — `bfc9d5e667ebfe0a2dd991e896129373bf350f5761cda04c6c64e52eec3d36b7`
- `docs/internal-readiness/phase28/P28_WEB_BUILD.log` — `e82a3c1825a57ccadc635de2a3540b0066df6358a300458c6b26060dbaa88b4f`

## 5. 无法提供完整差异的文件说明
- `apps/web/src/lib/w3/__tests__/phase28-save-reliability.test.ts` 为**新增文件**，无修改前版本，故无 diff；
  完整当前内容见 §1 引用与 `01_SAVE_STATE_MACHINE.md` §8。
- `api-error.ts` 与 `website.service.test.ts` 未进入初始即时 BEFORE 快照；其 BEFORE 基线取自 Phase27 修改前备份
  （`GCOS_BACKUP_20261211_141434/source_code/`，这两个文件在 Phase27 未改动，等同 Phase28 修改前状态）。
  diff 已据此生成（见 §3），基线来源如实说明。
- 上下文文件 `types.ts`、`Chrome.tsx`、`EditorApp.tsx`、`website.controller.ts` 本轮**未修改**，仅在
  `01_SAVE_STATE_MACHINE.md` 作必要上下文提供，无 diff。
- 浏览器执行、截图、DB 集成测试结果：不存在对应产物，无法提供（NOT_RUN / BLOCKED_EXTERNAL）。
