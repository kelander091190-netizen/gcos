import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { BLOCK_SCHEMAS } from "../registry";
import { RENDERED_BLOCK_TYPES, SiteRenderer, type RenderContext } from "../render";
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
});
