import { describe, expect, it } from "vitest";

import {
  initialSessionState,
  serializePage,
  serializeTheme,
  sessionReducer,
  type SessionState,
} from "../session";
import type { PageDoc } from "../types";

const page = (id: string, blocks: unknown[] = []): PageDoc => ({
  id,
  slug: id,
  title: id,
  isHome: false,
  status: "draft",
  blocks: blocks as PageDoc["blocks"],
});

function loadedState(pages: PageDoc[], theme: Record<string, string> = {}): SessionState {
  return sessionReducer(initialSessionState, {
    type: "LOAD_OK",
    site: { id: "s1", name: "s", slug: "s", status: "draft", hasRelease: false },
    pages,
    activePageId: pages[0]?.id ?? "",
    theme,
    source: "live",
  });
}

describe("Phase28-A1/A2 save reliability", () => {
  it("tracks page-level dirty independently: editing A does not mark B dirty", () => {
    let s = loadedState([page("A"), page("B")]);
    expect(s.pageDirty["A"]).toBe(false);
    expect(s.pageDirty["B"]).toBe(false);
    // insert a text block into active page A via REPLACE_BLOCKS
    s = sessionReducer(s, {
      type: "REPLACE_BLOCKS",
      blocks: [{ id: "b1", type: "text", props: { text: "x" } }] as PageDoc["blocks"],
    });
    expect(s.pageDirty["A"]).toBe(true);
    expect(s.pageDirty["B"]).toBe(false);
  });

  it("switching pages does not lose another page's dirty flag", () => {
    let s = loadedState([page("A"), page("B")]);
    s = sessionReducer(s, {
      type: "REPLACE_BLOCKS",
      blocks: [{ id: "b1", type: "text", props: {} }] as PageDoc["blocks"],
    });
    expect(s.pageDirty["A"]).toBe(true);
    s = sessionReducer(s, { type: "SET_PAGE", pageId: "B" });
    expect(s.pageDirty["A"]).toBe(true); // A stays dirty after switching away
    expect(s.activePageId).toBe("B");
  });

  it("SAVE_OK confirms only the immutable in-flight snapshot; edits during save stay dirty", () => {
    let s = loadedState([page("A")]);
    s = sessionReducer(s, {
      type: "REPLACE_BLOCKS",
      blocks: [{ id: "b1", type: "text", props: { text: "v1" } }] as PageDoc["blocks"],
    });
    const committed = serializePage(s.pages[0]);
    const theme = serializeTheme(s.theme);
    s = sessionReducer(s, {
      type: "SAVE_START",
      inFlight: { pageId: "A", pageSnapshot: committed, themeSnapshot: theme },
    });
    // user edits MORE while the request is in flight
    s = sessionReducer(s, {
      type: "REPLACE_BLOCKS",
      blocks: [{ id: "b1", type: "text", props: { text: "v2-new-edit" } }] as PageDoc["blocks"],
    });
    // server confirms the OLD snapshot (v1)
    s = sessionReducer(s, {
      type: "SAVE_CONFIRMED",
      at: "12:00:00",
      pageId: "A",
      committedPageSnapshot: committed,
      committedThemeSnapshot: theme,
    });
    expect(s.dirty).toBe(true); // NOT falsely marked saved
    expect(s.pageDirty["A"]).toBe(true);
    expect(s.saveState).toBe("dirty");
    expect(s.pageSavedSnapshot["A"]).toBe(committed);
  });

  it("SAVE_CONFIRMED clears dirty when current content equals committed snapshot", () => {
    let s = loadedState([page("A")]);
    s = sessionReducer(s, {
      type: "REPLACE_BLOCKS",
      blocks: [{ id: "b1", type: "text", props: { text: "v1" } }] as PageDoc["blocks"],
    });
    const committed = serializePage(s.pages[0]);
    const theme = serializeTheme(s.theme);
    s = sessionReducer(s, {
      type: "SAVE_CONFIRMED",
      at: "12:01:00",
      pageId: "A",
      committedPageSnapshot: committed,
      committedThemeSnapshot: theme,
      updatedAt: "2026-12-11T12:01:00.000Z",
    });
    expect(s.dirty).toBe(false);
    expect(s.pageDirty["A"]).toBe(false);
    expect(s.saveState).toBe("saved");
    expect(s.pageUpdatedAt["A"]).toBe("2026-12-11T12:01:00.000Z");
  });

  it("SAVE_FAIL and CONFLICT never clear dirty", () => {
    let base = loadedState([page("A")]);
    base = sessionReducer(base, {
      type: "REPLACE_BLOCKS",
      blocks: [{ id: "b1", type: "text", props: {} }] as PageDoc["blocks"],
    });
    const failed = sessionReducer(base, {
      type: "SAVE_FAIL",
      error: { code: "NETWORK_ERROR", message: "offline", requestId: "r", retryable: true, scope: "save", at: "t" },
    });
    expect(failed.dirty).toBe(true);
    expect(failed.saveState).toBe("failed");
    const conflict = sessionReducer(base, {
      type: "CONFLICT",
      error: { code: "DRAFT_VERSION_CONFLICT", message: "conflict", requestId: "r", retryable: false, scope: "save", at: "t" },
    });
    expect(conflict.dirty).toBe(true);
    expect(conflict.saveState).toBe("conflict");
  });

  it("theme dirty is tracked separately from page blocks", () => {
    let s = loadedState([page("A")]);
    expect(s.themeDirty).toBe(false);
    s = sessionReducer(s, { type: "SET_THEME", patch: { brand: "#123456" } });
    expect(s.themeDirty).toBe(true);
    expect(s.pageDirty["A"]).toBe(false);
  });
});
