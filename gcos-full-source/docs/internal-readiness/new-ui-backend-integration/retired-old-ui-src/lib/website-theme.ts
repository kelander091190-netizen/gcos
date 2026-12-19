/**
 * GCOS Website Builder W1-B — website theme presets & rendering tokens.
 * Keys map 1:1 to W1-A validateThemeTokens whitelist:
 *   brand, bg, fg, muted, radius, font, accent
 * Values are safe CSS primitives (no ; { } ( ) < >), so they pass backend
 * validation. Theme is stored at website level (W1-A website_theme) and applied
 * via CSS variables — never hard-coded into individual blocks.
 */
import type { ThemeTokens } from './website-api';

export interface ThemePreset {
  id: string;
  label: string;
  description: string;
  tokens: Required<ThemeTokens>;
}

export const DEFAULT_THEME: Required<ThemeTokens> = {
  brand: '#8b6cff',
  bg: '#ffffff',
  fg: '#171821',
  muted: '#5e6272',
  radius: '10px',
  font: 'system',
  accent: '#5b8cff',
};

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'violet',
    label: '高雅紫',
    description: 'GCOS 品牌默认风格',
    tokens: {
      brand: '#8b6cff',
      bg: '#ffffff',
      fg: '#171821',
      muted: '#5e6272',
      radius: '10px',
      font: 'system',
      accent: '#5b8cff',
    },
  },
  {
    id: 'ocean',
    label: '海洋蓝',
    description: '清爽专业的蓝色调',
    tokens: {
      brand: '#2563eb',
      bg: '#f5f9ff',
      fg: '#0f172a',
      muted: '#475569',
      radius: '8px',
      font: 'system',
      accent: '#0ea5e9',
    },
  },
  {
    id: 'forest',
    label: '森林绿',
    description: '自然温和的绿色调',
    tokens: {
      brand: '#0f9d76',
      bg: '#f6fbf8',
      fg: '#10231b',
      muted: '#4b6b5c',
      radius: '14px',
      font: 'system',
      accent: '#65a30d',
    },
  },
];

/** Convert theme tokens to CSS custom properties for the preview renderer. */
export function themeToCssVars(tokens: ThemeTokens): React.CSSProperties {
  const t = { ...DEFAULT_THEME, ...tokens };
  return {
    '--wb-brand': t.brand,
    '--wb-bg': t.bg,
    '--wb-fg': t.fg,
    '--wb-muted': t.muted,
    '--wb-radius': t.radius,
    '--wb-accent': t.accent,
    fontFamily:
      t.font === 'serif'
        ? 'Georgia, "Times New Roman", serif'
        : t.font === 'mono'
          ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
          : 'Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
  } as React.CSSProperties;
}

export const THEME_FIELD_LABELS: Record<keyof ThemeTokens, string> = {
  brand: '主色',
  bg: '页面背景',
  fg: '文字颜色',
  muted: '辅助文字',
  radius: '按钮圆角',
  font: '字体',
  accent: '辅助色',
};

export const FONT_OPTIONS = [
  { value: 'system', label: '系统无衬线' },
  { value: 'serif', label: '衬线' },
  { value: 'mono', label: '等宽' },
];
