import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Static binding checks: the W2 editor UI must call the REAL W2 API client and
 * never render inert/placeholder buttons. Source is read directly so a fake
 * onClick cannot satisfy the test.
 */
const editor = readFileSync(
  resolve(process.cwd(), 'src/components/website-editor/website-editor.tsx'),
  'utf8',
);
const dialogs = readFileSync(
  resolve(process.cwd(), 'src/components/website-editor/website-w2-dialogs.tsx'),
  'utf8',
);
const toolbar = readFileSync(
  resolve(process.cwd(), 'src/components/website-editor/editor-toolbar.tsx'),
  'utf8',
);
const client = readFileSync(resolve(process.cwd(), 'src/lib/website-api.ts'), 'utf8');

describe('Website Builder W2 static bindings', () => {
  it('exposes all W2 API client functions in one place', () => {
    for (const fn of [
      'createPage',
      'renamePage',
      'deletePage',
      'reorderPages',
      'setHomePage',
      'getSettings',
      'updateSettings',
      'exportTemplate',
      'importTemplate',
      'listThemePresets',
    ]) {
      expect(client).toContain(`export function ${fn}(`);
    }
  });

  it('dialogs call the real backend for every management action', () => {
    for (const fn of [
      'createPage(',
      'renamePage(',
      'deletePage(',
      'reorderPages(',
      'setHomePage(',
      'getSettings(',
      'updateSettings(',
      'exportTemplate(',
      'importTemplate(',
      'listThemePresets(',
      'listPages(',
    ]) {
      expect(dialogs, fn).toContain(fn);
    }
    expect(dialogs).not.toMatch(/onClick=\{\(\) => \{\s*\}\}/);
    expect(dialogs).toContain('disabled={busy}');
  });

  it('editor wires toolbar buttons to real dialog state', () => {
    for (const prop of ['onPages', 'onSettings', 'onTemplates']) {
      expect(toolbar).toContain(prop);
      expect(editor).toContain(prop);
    }
    expect(editor).toContain('<PageManagerDialog');
    expect(editor).toContain('<SiteSettingsDialog');
    expect(editor).toContain('<TemplateDialog');
    expect(editor).toContain('onImported={() => void loadData()}');
  });

  it('restores server-side theme tokens instead of a hard-coded default', () => {
    const useEditor = readFileSync(
      resolve(process.cwd(), 'src/components/website-editor/use-editor.ts'),
      'utf8',
    );
    expect(useEditor).toContain('page.theme_tokens');
  });
});
