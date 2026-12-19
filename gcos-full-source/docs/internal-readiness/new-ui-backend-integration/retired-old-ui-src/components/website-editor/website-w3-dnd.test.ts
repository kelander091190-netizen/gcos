import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { reorderTopLevel } from './use-editor';

/**
 * W3 minimal free-drag capability: reorder of top-level draft_blocks only.
 * The pure reorder semantics are tested directly; the bindings are checked
 * statically so a decorative drag handler cannot satisfy the test without
 * actually going through the existing editor save path.
 */
const read = (name: string) =>
  readFileSync(resolve(process.cwd(), 'src/components/website-editor', name), 'utf8');
const editorSrc = read('use-editor.ts');
const librarySrc = read('block-library.tsx');
const containerSrc = read('website-editor.tsx');

describe('W3 top-level block reorder (pure logic)', () => {
  const items = ['header', 'hero', 'text', 'footer'];

  it('moves a block from an earlier index to a later index', () => {
    expect(reorderTopLevel(items, 0, 2)).toEqual(['hero', 'text', 'header', 'footer']);
  });

  it('moves a block from a later index to an earlier index', () => {
    expect(reorderTopLevel(items, 3, 1)).toEqual(['header', 'footer', 'hero', 'text']);
  });

  it('does not mutate the input array', () => {
    const copy = [...items];
    const result = reorderTopLevel(items, 0, 3);
    expect(items).toEqual(copy);
    expect(result).not.toBe(items);
  });

  it('returns the same reference for no-op or out-of-range drags', () => {
    expect(reorderTopLevel(items, 1, 1)).toBe(items);
    expect(reorderTopLevel(items, -1, 2)).toBe(items);
    expect(reorderTopLevel(items, 0, 4)).toBe(items);
    expect(reorderTopLevel(items, 1.5, 2)).toBe(items);
    expect(reorderTopLevel([], 0, 0)).toEqual([]);
  });
});

describe('W3 drag-and-drop bindings', () => {
  it('routes reorder through the existing commit/autosave path, not a second engine', () => {
    expect(editorSrc).toContain('export function reorderTopLevel');
    expect(editorSrc).toContain('const moveBlockToIndex');
    expect(editorSrc).toMatch(/const next = reorderTopLevel\(cur\.blocks, from, to\);/);
    expect(editorSrc).toMatch(/if \(next === cur\.blocks\) return;/);
    expect(editorSrc).toMatch(/commit\(\{ blocks: next, theme: cur\.theme \}\);/);
    expect(editorSrc).toMatch(/moveBlockToIndex,\s*moveBlockTo,\s*duplicateBlock/);
    // Still the original single save path.
    expect(editorSrc).toContain('AutosaveQueue');
    expect(editorSrc).toContain('saveDraft(pageId');
    expect(editorSrc).not.toContain('fetch(');
  });

  it('implements HTML5 drag-and-drop on top-level layer items only', () => {
    for (const token of [
      'onReorder',
      'draggable={topLevel}',
      'onDragStart',
      'onDragOver',
      'onDrop',
      'onDragEnd',
      'dataTransfer',
      'effectAllowed',
      'dropEffect',
    ]) {
      expect(librarySrc, token).toContain(token);
    }
    expect(librarySrc).toMatch(/onReorder\(from, i\)/);
    expect(librarySrc).toContain('listItems(b.children, depth + 1, false)');
  });

  it('keeps keyboard-accessible up/down buttons', () => {
    expect(librarySrc).toContain('title="上移"');
    expect(librarySrc).toContain('title="下移"');
    expect(librarySrc).toContain('aria-label="上移区块"');
    expect(librarySrc).toContain('aria-label="下移区块"');
    expect(librarySrc).toContain('onMove(b.id, -1)');
    expect(librarySrc).toContain('onMove(b.id, 1)');
  });

  it('wires the library reorder callback to real editor state', () => {
    expect(containerSrc).toContain('<BlockLibrary');
    expect(containerSrc).toContain('onReorder={editor.moveBlockToIndex}');
    expect(containerSrc).toContain('<CanvasDropZone');
    expect(containerSrc).toContain('BlockNodeRenderer(');
    expect(containerSrc).toContain('onPublish={() => {');
  });
});
