import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * P18-C accessibility regression: every Website Builder modal must opt into
 * the SAME focus manager, and the editor must expose keyboard equivalents for
 * multi-select, grouping, duplication, deletion and position nudging.
 */
const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

describe('Phase18 P18-C focus and keyboard parity', () => {
  const hook = read('src/components/website-editor/use-dialog-focus.ts');

  it('shared focus manager traps Tab, handles Escape and restores focus', () => {
    expect(hook).toContain("event.key === 'Escape'");
    expect(hook).toContain("event.key !== 'Tab'");
    expect(hook).toContain('event.shiftKey && active === head');
    expect(hook).toContain('!event.shiftKey && active === tail');
    expect(hook).toContain('previous?.isConnected');
  });

  it('all five builder modals use the shared trap with dialog semantics', () => {
    for (const file of [
      'publish-dialog.tsx',
      'preview-modal.tsx',
      'version-history-dialog.tsx',
      'pickers.tsx',
    ]) {
      const src = read(`src/components/website-editor/${file}`);
      expect(src, file).toContain('useDialogFocus');
      expect(src, file).toContain('role="dialog"');
      expect(src, file).toContain('aria-modal="true"');
    }
    // pickers.tsx exports two dialogs.
    const pickers = read('src/components/website-editor/pickers.tsx');
    expect(pickers.match(/useDialogFocus\(/g) ?? []).toHaveLength(2);
  });

  it('canvas keyboard map covers multi-select, grouping and position parity', () => {
    const editor = read('src/components/website-editor/website-editor.tsx');
    for (const token of [
      "key === 'a'",
      "key === 'g'",
      "key === 'd'",
      "e.key === 'Delete'",
      "e.key === 'Escape'",
      'e.altKey',
      'editor.nudgeSelected',
    ]) {
      expect(editor).toContain(token);
    }
  });
});
