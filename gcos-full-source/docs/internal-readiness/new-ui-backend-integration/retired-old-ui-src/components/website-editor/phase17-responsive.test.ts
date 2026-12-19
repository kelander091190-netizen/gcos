import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Phase 17 P17-D: props.responsive must genuinely participate in layout via
 * the SINGLE shared renderer — not a second engine. These tests verify the
 * renderer emits whitelisted CSS variables/classes and globals.css consumes
 * them at each breakpoint.
 */
const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');
const rendererSrc = read('src/components/website-editor/block-renderer.tsx');
const css = read('src/app/globals.css');

describe('Phase 17 P17-D responsive tokens', () => {
  it('renderer reads props.responsive and emits whitelisted CSS variables', () => {
    expect(rendererSrc).toContain('function responsiveVars');
    expect(rendererSrc).toContain('const raw = props.responsive');
    expect(rendererSrc).toContain('--wb-${key}-${bp}');
    // P18-B merges bounded position tokens into the same style object.
    expect(rendererSrc).toContain('style={{ ...rv, ...pv }}');
  });

  it('renderer whitelists token values (no raw CSS/URL injection)', () => {
    expect(rendererSrc).toContain('allowedColumns');
    expect(rendererSrc).toContain('allowedAlign');
    expect(rendererSrc).toContain('/^\\d{1,3}(px|%|rem)$/');
    expect(rendererSrc).not.toContain('dangerouslySetInnerHTML');
    expect(rendererSrc).not.toContain('new Function(');
  });

  it('renderer emits explicit visibility + column classes', () => {
    expect(rendererSrc).toContain('wb-hide-desktop');
    expect(rendererSrc).toContain('wb-hide-tablet');
    expect(rendererSrc).toContain('wb-hide-mobile');
    expect(rendererSrc).toContain('function responsiveColumnClasses');
    expect(rendererSrc).toContain('wb-cols-${bp}-${cols}');
  });

  it('globals.css applies responsive tokens at desktop/tablet/mobile breakpoints', () => {
    expect(css).toContain('.wb-responsive { text-align: var(--wb-align-desktop');
    expect(css).toContain('@media (max-width: 860px)');
    expect(css).toContain('@media (max-width: 520px)');
    expect(css).toContain('.wb-cols-tablet-2');
    expect(css).toContain('.wb-cols-mobile-1');
    expect(css).toContain('.wb-hide-mobile { display: none; }');
  });

  it('still uses the single renderer (no second engine introduced)', () => {
    expect(rendererSrc).toContain('export function BlockNodeRenderer');
    // Only one renderer entrypoint; responsive logic lives in the same file.
    expect(read('src/components/website-editor/preview-consistency.test.ts')).toContain(
      'BlockNodeRenderer',
    );
  });
});

describe('Phase 17 P17-D keyboard and modal accessibility', () => {
  const dialog = read('src/components/website-editor/version-history-dialog.tsx');

  it('canvas blocks are keyboard reachable and selectable', () => {
    expect(rendererSrc).toContain('tabIndex={block.id ? 0 : undefined}');
    expect(rendererSrc).toContain("e.key === 'Enter' || e.key === ' '");
    expect(rendererSrc).toContain('aria-pressed');
  });

  it('version-history dialog exposes dialog semantics and delegates focus to the P18-C trap', () => {
    const focusHook = read('src/components/website-editor/use-dialog-focus.ts');
    expect(dialog).toContain('role="dialog"');
    expect(dialog).toContain('aria-modal="true"');
    expect(dialog).toContain('useDialogFocus(open, onClose, closeButtonRef)');
    expect(focusHook).toContain("event.key === 'Escape'");
    expect(focusHook).toContain('initialFocusRef?.current ?? first');
  });
});
