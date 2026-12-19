import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Preview and public pages must use the one shared renderer and site style. */
const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

const renderer = read('src/components/website-editor/block-renderer.tsx');
const preview = read('src/components/website-editor/preview-modal.tsx');
const editor = read('src/components/website-editor/website-editor.tsx');
const publicView = read('src/app/w/[slug]/public-website-view.tsx');
const css = read('src/app/globals.css');

describe('W3 preview/public renderer consistency', () => {
  it('shares one renderer module rather than a second rendering path', () => {
    expect(renderer).toContain('export function BlockRenderer');
    expect(renderer).toContain('export function BlockNodeRenderer');
    expect(preview).toContain("from './block-renderer'");
    expect(publicView).toContain("from '../../../components/website-editor/block-renderer'");
    expect(editor).toContain("from './block-renderer'");
    expect(editor).not.toContain('dangerouslySetInnerHTML');
    expect(renderer).not.toContain('dangerouslySetInnerHTML');
  });

  it('uses the same site style class in editor, preview and public output', () => {
    expect(renderer).toContain('className="wb-canvas-site"');
    expect(editor).toContain('className="wb-canvas-site"');
    expect(css).toContain('.wb-canvas-site');
    expect(css).toContain('.public-site .wb-canvas-site');
  });

  it('keeps editing-only affordances out of the public renderer contract', () => {
    expect(publicView).toContain('selectedId={null}');
    expect(preview).toContain('selectedId={null}');
  });
});
