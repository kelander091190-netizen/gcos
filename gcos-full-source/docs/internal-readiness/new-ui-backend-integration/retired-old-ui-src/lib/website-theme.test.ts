import { describe, it, expect } from 'vitest';
import { DEFAULT_THEME, THEME_PRESETS, themeToCssVars, THEME_FIELD_LABELS } from './website-theme';

describe('Website theme presets', () => {
  it('provides at least 3 presets with all whitelisted token keys', () => {
    expect(THEME_PRESETS.length).toBeGreaterThanOrEqual(3);
    const keys = ['brand', 'bg', 'fg', 'muted', 'radius', 'font', 'accent'];
    for (const preset of THEME_PRESETS) {
      for (const k of keys) expect((preset.tokens as Record<string, string>)[k]).toBeDefined();
    }
  });

  it('all preset values pass backend-safe primitive constraints', () => {
    for (const preset of THEME_PRESETS) {
      for (const [k, v] of Object.entries(preset.tokens)) {
        expect(typeof v, `${preset.id}.${k}`).toBe('string');
        // backend rejects ; { } ( ) < > and length > 100
        expect(/[;{}()<>]/.test(v), `${preset.id}.${k}=${v}`).toBe(false);
        expect(v.length).toBeLessThanOrEqual(100);
      }
    }
    for (const v of Object.values(DEFAULT_THEME)) expect(/[;{}()<>]/.test(v)).toBe(false);
  });

  it('maps tokens to CSS variables without leaking raw code', () => {
    const style = themeToCssVars({ brand: '#123456', radius: '8px', font: 'serif' });
    const rec = style as Record<string, unknown>;
    expect(rec['--wb-brand']).toBe('#123456');
    expect(rec['--wb-radius']).toBe('8px');
    expect(String(rec.fontFamily)).toContain('serif');
  });

  it('exposes human labels for every token', () => {
    for (const k of Object.keys(DEFAULT_THEME) as Array<keyof typeof DEFAULT_THEME>) {
      expect(THEME_FIELD_LABELS[k]).toBeDefined();
    }
  });
});
