import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { BLOCK_SCHEMAS } from "../registry";
import { RENDERED_BLOCK_TYPES, SiteRenderer, positionStyle, type RenderContext } from "../render";
import { parseReleasePreview } from "../release-view";
import type { BlockNode, Device } from "../types";

const DEVICES: Device[] = ["desktop", "tablet", "mobile"];

function context(device: Device): RenderContext {
  return {
    mode: "preview",
    device,
    theme: { brand: "#2563eb", bg: "#ffffff", fg: "#0f172a" },
    products: {},
    productSource: "unavailable",
    imageUrl: () => null,
    interactiveLinks: false,
  };
}

function render(blocks: BlockNode[], device: Device): string {
  return renderToStaticMarkup(createElement(SiteRenderer, { blocks, ctx: context(device) }));
}

describe("Phase30 54-block runtime matrix", () => {
  it("renders every registered schema in all three devices", () => {
    expect(BLOCK_SCHEMAS).toHaveLength(54);
    const missing = BLOCK_SCHEMAS.map((schema) => schema.type).filter(
      (type) => !RENDERED_BLOCK_TYPES.has(type),
    );
    expect(missing).toEqual([]);

    const failures: string[] = [];
    for (const schema of BLOCK_SCHEMAS) {
      const block: BlockNode = {
        id: `p30-${schema.type}`,
        type: schema.type,
        props: { ...schema.defaults },
      };
      for (const device of DEVICES) {
        try {
          const html = render([block], device);
          if (!html.includes(`data-block-type="${schema.type}"`)) {
            failures.push(`${schema.type}/${device}: missing rendered node`);
          }
          if (!html.includes(`data-w3-device="${device}"`)) {
            failures.push(`${schema.type}/${device}: missing device marker`);
          }
        } catch (error) {
          failures.push(`${schema.type}/${device}: ${String(error)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("applies responsive visibility through the shared renderer", () => {
    const failures: string[] = [];
    for (const schema of BLOCK_SCHEMAS.filter((item) => item.responsive)) {
      const block: BlockNode = {
        id: `p30-responsive-${schema.type}`,
        type: schema.type,
        props: {
          ...schema.defaults,
          responsive: { mobile: { visible: false } },
        },
      };
      try {
        const desktop = render([block], "desktop");
        const mobile = render([block], "mobile");
        if (!desktop.includes(`data-block-type="${schema.type}"`)) {
          failures.push(`${schema.type}: desktop missing`);
        }
        if (mobile.includes(`data-block-type="${schema.type}"`)) {
          failures.push(`${schema.type}: mobile hide ignored`);
        }
      } catch (error) {
        failures.push(`${schema.type}: ${String(error)}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it("does not crash on invalid props", () => {
    const failures: string[] = [];
    for (const schema of BLOCK_SCHEMAS) {
      const block: BlockNode = {
        id: `p30-invalid-${schema.type}`,
        type: schema.type,
        props: { text: 123, columns: [], items: null, responsive: "invalid" },
      };
      for (const device of DEVICES) {
        try {
          render([block], device);
        } catch (error) {
          failures.push(`${schema.type}/${device}: ${String(error)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("round-trips immutable release blocks through the preview parser", () => {
    const blocks: BlockNode[] = BLOCK_SCHEMAS.map((schema, index) => ({
      id: `release-${index}`,
      type: schema.type,
      props: { ...schema.defaults },
    }));
    const parsed = parseReleasePreview({
      id: "release-1",
      release_no: "7",
      immutable: true,
      theme_snapshot: { brand: "#2563eb" },
      pages: [{ page_id: "page-1", version_id: "version-1", slug: "home", title: "首页", blocks }],
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.pages[0]?.blocks).toHaveLength(54);
    expect(parsed?.pages[0]?.blocks.map((block) => block.type)).toEqual(
      BLOCK_SCHEMAS.map((schema) => schema.type),
    );
    const html = render(parsed?.pages[0]?.blocks ?? [], "desktop");
    for (const schema of BLOCK_SCHEMAS) {
      expect(html).toContain(`data-block-type="${schema.type}"`);
    }
  });

  it("emits only bounded, registry-safe per-device offsets in the shared renderer", () => {
    const block: BlockNode = {
      id: "positioned",
      type: "heading",
      props: {
        title: "定位",
        position: {
          desktop: { enabled: true, x: 12.5, y: -24 },
          mobile: { enabled: true, x: 999, y: -999 },
        },
      },
    };
    expect(positionStyle(block, "desktop")).toEqual({ position: "relative", left: "12.5%", top: "-24px" });
    expect(positionStyle(block, "mobile")).toEqual({ position: "relative", left: "100%", top: "-100px" });
    expect(positionStyle(block, "tablet")).toEqual({});
    const html = render([block], "desktop");
    expect(html).toContain('data-w3-position-enabled="1"');
    expect(html).toContain('data-w3-position-x="12.5"');
    expect(html).toContain('left:12.5%');
  });

  it("clips out-of-bounds positioned blocks in public/preview without changing editor canvas", () => {
    const block: BlockNode = {
      id: "positioned-overflow",
      type: "heading",
      props: {
        title: "定位边界",
        position: { desktop: { enabled: true, x: 88, y: 0 } },
      },
    };
    const publicHtml = renderToStaticMarkup(
      createElement(SiteRenderer, {
        blocks: [block],
        ctx: { ...context("desktop"), mode: "public" },
      }),
    );
    const editHtml = renderToStaticMarkup(
      createElement(SiteRenderer, {
        blocks: [block],
        ctx: { ...context("desktop"), mode: "edit" },
      }),
    );
    expect(publicHtml).toContain("overflow-x:clip");
    expect(publicHtml).toContain("left:88%");
    expect(editHtml).not.toContain("overflow-x:clip");
    expect(editHtml).toContain("left:88%");
  });
});
