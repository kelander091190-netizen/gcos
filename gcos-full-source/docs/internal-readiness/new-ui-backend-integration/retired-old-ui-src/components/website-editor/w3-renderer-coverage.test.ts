import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * P15 P0-C: every registered W3 block type must be handled by the ONE shared
 * renderer. Prevents published pages from degrading to "unknown block type".
 */
const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');
const blocksSrc = read('src/lib/website-blocks.ts');
const backendRegistrySrc = read('../api/src/website/block-registry.ts');
const rendererSrc = read('src/components/website-editor/block-renderer.tsx');
const css = read('src/app/globals.css');

describe('W3 renderer catalogue coverage (single engine)', () => {
  it('renders every registered block type with a concrete case', () => {
    const registered = new Set<string>([
      ...Array.from(blocksSrc.matchAll(/sch\(\s*'([a-z0-9_]+)'/g), (m) => m[1]),
      ...Array.from(blocksSrc.matchAll(/schema\(\s*'([a-z0-9_]+)'/g), (m) => m[1]),
      ...Array.from(backendRegistrySrc.matchAll(/schema\(\s*'([a-z0-9_]+)'/g), (m) => m[1]),
    ]);
    const cases = new Set<string>(
      Array.from(rendererSrc.matchAll(/case '([a-z0-9_]+)'/g), (m) => m[1]),
    );
    const missing = [...registered].filter((t) => !cases.has(t)).sort();
    expect(registered.size).toBeGreaterThan(40);
    expect(missing, `registered types without renderer: ${missing.join(', ')}`).toEqual([]);
  });

  it('keeps the shared renderer free of HTML/JS injection sinks', () => {
    expect(rendererSrc).not.toContain('dangerouslySetInnerHTML');
    expect(rendererSrc).not.toContain('eval(');
    expect(rendererSrc).not.toContain('new Function(');
  });

  it('defines styles for W3 layout primitives without horizontal overflow', () => {
    for (const cls of ['.wb-w3-grid', '.wb-w3-section', '.wb-w3-cards', '.wb-w3-card']) {
      expect(css, cls).toContain(cls);
    }
    expect(css).toContain('box-sizing: border-box');
  });
});
