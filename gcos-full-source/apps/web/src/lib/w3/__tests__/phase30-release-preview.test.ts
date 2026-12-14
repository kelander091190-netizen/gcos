import { describe, it, expect } from "vitest";
import { parseReleasePreview } from "../release-view";

/**
 * P30 regression: the immutable release-preview endpoint returns ONE release
 * object (with a `pages` array of page snapshots). A previous implementation
 * derived the preview's identity via parseReleaseSummaries(input), whose
 * pickArray() grabbed `input.pages` and treated the first page as a release,
 * yielding id='r1'. That made preview.id !== rollbackTarget.id and silently
 * disabled the "confirm rollback" button even though the API returned 200.
 */
describe("Phase30 immutable release preview parsing", () => {
  const releaseId = "01M9KFBZA4H7PKPB02YB8BHX8Y";
  const pageId = "01M9D8S88Y25Q9THQ7K9S0TTAZ";
  const versionId = "01M9KFBZA3YB0G13WRKAYXNFW8";

  function apiPreview(overrides: Record<string, unknown> = {}) {
    return {
      id: releaseId,
      tenant_id: "01M98TND3HRH6W1K1P0DXEN5ZS",
      website_id: "01M9D8S88NTGS95GS9TQYTAT74",
      release_no: "7",
      pages: [
        {
          page_id: pageId,
          version_id: versionId,
          blocks: [{ v: 1, id: "b0", type: "heading", props: { title: "snapshot" } }],
          slug: "home",
          title: "Phase23 Fictional Home",
        },
      ],
      theme_snapshot: {},
      note: "phase30-e2e",
      created_at: "2026-12-11T21:15:26.909Z",
      immutable: true,
      ...overrides,
    };
  }

  it("keeps the release id from the preview object (not from its first page)", () => {
    const parsed = parseReleasePreview(apiPreview());
    expect(parsed).not.toBeNull();
    expect(parsed!.id).toBe(releaseId);
    expect(parsed!.version).toBe("7");
    expect(parsed!.immutable).toBe(true);
  });

  it("parses page snapshots with immutable version refs and blocks", () => {
    const parsed = parseReleasePreview(apiPreview())!;
    expect(parsed.pages).toHaveLength(1);
    expect(parsed.pages[0].pageId).toBe(pageId);
    expect(parsed.pages[0].versionId).toBe(versionId);
    expect(parsed.pages[0].blocks[0].type).toBe("heading");
  });

  it("matches the rollback target id exactly so confirm can be enabled", () => {
    const rollbackTargetId = releaseId;
    const parsed = parseReleasePreview(apiPreview())!;
    expect(parsed.id === rollbackTargetId).toBe(true);
  });

  it("does not fabricate an identity when the preview object has no id", () => {
    const withoutId = apiPreview();
    delete (withoutId as Record<string, unknown>).id;
    expect(parseReleasePreview(withoutId)).toBeNull();
  });

  it("rejects non-object input", () => {
    expect(parseReleasePreview(null)).toBeNull();
    expect(parseReleasePreview([apiPreview()])).toBeNull();
  });
});
