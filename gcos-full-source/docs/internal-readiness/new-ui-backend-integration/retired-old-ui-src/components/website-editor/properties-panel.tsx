'use client';

/**
 * Dynamic property panel with W3 four-group organization:
 * 内容 / 布局 / 样式 / 响应式. All emitted prop keys stay in the backend
 * whitelist; product/image pickers use real GCOS data; price is never editable.
 */
import { useState } from 'react';
import type { Block, FieldDef } from '../../lib/website-blocks';
import { SPEC_BY_TYPE } from '../../lib/website-blocks';
import { FONT_OPTIONS, THEME_FIELD_LABELS } from '../../lib/website-theme';
import type { ThemeTokens } from '../../lib/website-api';
import { ImagePicker, ProductPicker } from './pickers';

type PickerState = { field: FieldDef; multiple: boolean } | null;
type GroupKey = 'content' | 'layout' | 'style';
const GROUPS: Array<{ key: GroupKey; label: string }> = [
  { key: 'content', label: '内容' },
  { key: 'layout', label: '布局' },
  { key: 'style', label: '样式' },
];

function groupOf(field: FieldDef): GroupKey {
  const contentKinds = [
    'text',
    'textarea',
    'url',
    'image',
    'images',
    'product',
    'products',
    'socialLinks',
    'faqItems',
    'items',
    'links',
  ];
  if (contentKinds.includes(field.kind)) return 'content';
  if (['align', 'select'].includes(field.kind)) {
    if (['color', 'background', 'radius', 'font', 'size', 'variant'].includes(field.key))
      return 'style';
    return 'layout';
  }
  if (['color'].includes(field.kind)) return 'style';
  return 'layout';
}

function FieldRow({
  field,
  value,
  onChange,
  onPick,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
  onPick: (field: FieldDef) => void;
}) {
  const str = typeof value === 'string' ? value : '';

  if (field.kind === 'product' || field.kind === 'products') {
    const ids =
      field.kind === 'products'
        ? Array.isArray(value)
          ? (value as string[])
          : []
        : typeof value === 'string' && value
          ? [value]
          : [];
    return (
      <div className="wb-field">
        <label>{field.label}</label>
        <button className="wb-pick-btn" type="button" onClick={() => onPick(field)}>
          {ids.length ? `已选 ${ids.length} 项 · 点击更换` : '选择真实商品…'}
        </button>
        {field.hint && <small className="wb-hint">{field.hint}</small>}
      </div>
    );
  }
  if (field.kind === 'image' || field.kind === 'images') {
    const ids = Array.isArray(value)
      ? (value as string[])
      : typeof value === 'string' && value
        ? [value]
        : [];
    return (
      <div className="wb-field">
        <label>{field.label}</label>
        <button className="wb-pick-btn" type="button" onClick={() => onPick(field)}>
          {ids.length ? `已选 ${ids.length} 张图片 · 点击更换` : '从文件库选择…'}
        </button>
      </div>
    );
  }
  if (field.kind === 'socialLinks') {
    const links = Array.isArray(value) ? (value as Array<Record<string, string>>) : [];
    const setLink = (i: number, key: string, v: string) => {
      onChange(links.map((l, idx) => (idx === i ? { ...l, [key]: v } : l)));
    };
    return (
      <div className="wb-field">
        <label>{field.label}</label>
        {links.map((l, i) => (
          <div key={i} className="wb-subrow">
            <input
              className="input"
              placeholder="平台"
              value={l.platform ?? ''}
              onChange={(e) => setLink(i, 'platform', e.target.value)}
            />
            <input
              className="input"
              placeholder="名称"
              value={l.label ?? ''}
              onChange={(e) => setLink(i, 'label', e.target.value)}
            />
            <input
              className="input"
              placeholder="https://…"
              value={l.url ?? ''}
              onChange={(e) => setLink(i, 'url', e.target.value)}
            />
            <button
              className="btn btn-icon btn-ghost"
              onClick={() => onChange(links.filter((_, idx) => idx !== i))}
              aria-label="删除"
            >
              ✕
            </button>
          </div>
        ))}
        <button
          className="btn btn-sm btn-ghost"
          onClick={() => onChange([...links, { platform: '', label: '', url: '' }])}
        >
          + 添加链接
        </button>
      </div>
    );
  }
  if (field.kind === 'faqItems' || field.kind === 'items') {
    const items = Array.isArray(value) ? (value as Array<Record<string, string>>) : [];
    const setItem = (i: number, key: string, v: string) => {
      onChange(items.map((it, idx) => (idx === i ? { ...it, [key]: v } : it)));
    };
    return (
      <div className="wb-field">
        <label>{field.label}</label>
        {items.map((it, i) => (
          <div key={i} className="wb-faq-edit">
            <input
              className="input"
              placeholder="标题 / 问题"
              value={it.title ?? it.q ?? ''}
              onChange={(e) => setItem(i, 'title' in it ? 'title' : 'q', e.target.value)}
            />
            <textarea
              className="input"
              placeholder="说明 / 答案"
              value={it.text ?? it.a ?? ''}
              onChange={(e) => setItem(i, 'text' in it ? 'text' : 'a', e.target.value)}
            />
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => onChange(items.filter((_, idx) => idx !== i))}
            >
              删除此项
            </button>
          </div>
        ))}
        <button
          className="btn btn-sm btn-ghost"
          onClick={() => onChange([...items, { title: '', text: '' }])}
        >
          + 添加条目
        </button>
      </div>
    );
  }
  if (field.kind === 'links') {
    const links = Array.isArray(value) ? (value as Array<Record<string, string>>) : [];
    const set = (i: number, v: string) => {
      onChange(links.map((l, idx) => (idx === i ? { ...l, url: v } : l)));
    };
    return (
      <div className="wb-field">
        <label>{field.label}</label>
        {links.map((l, i) => (
          <div key={i} className="wb-subrow">
            <input
              className="input"
              placeholder="https://…"
              value={l.url ?? ''}
              onChange={(e) => set(i, e.target.value)}
            />
            <button
              className="btn btn-icon btn-ghost"
              onClick={() => onChange(links.filter((_, idx) => idx !== i))}
              aria-label="删除"
            >
              ✕
            </button>
          </div>
        ))}
        <button className="btn btn-sm btn-ghost" onClick={() => onChange([...links, { url: '' }])}>
          + 添加链接
        </button>
      </div>
    );
  }
  if (field.kind === 'select' || field.kind === 'align') {
    const opts = field.options ?? [];
    return (
      <div className="wb-field">
        <label>{field.label}</label>
        <select className="input" value={str} onChange={(e) => onChange(e.target.value)}>
          {!opts.some((o) => o.value === str) && <option value={str}>{str || '请选择'}</option>}
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
    );
  }
  if (field.kind === 'color') {
    return (
      <div className="wb-field">
        <label>{field.label}</label>
        <div className="wb-color-row">
          <input
            type="color"
            value={/^#[0-9a-fA-F]{6}$/.test(str) ? str : '#8b6cff'}
            onChange={(e) => onChange(e.target.value)}
          />
          <input
            className="input"
            value={str}
            placeholder="#rrggbb"
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      </div>
    );
  }
  if (field.kind === 'url') {
    return (
      <div className="wb-field">
        <label>{field.label}</label>
        <input
          className="input"
          value={str}
          placeholder="https:// 或 / 开头"
          onChange={(e) => onChange(e.target.value)}
        />
        <small className="wb-hint">仅支持 https 链接或站内路径</small>
      </div>
    );
  }
  if (field.kind === 'textarea') {
    return (
      <div className="wb-field">
        <label>{field.label}</label>
        <textarea
          className="input"
          rows={4}
          value={str}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    );
  }
  return (
    <div className="wb-field">
      <label>{field.label}</label>
      <input
        className="input"
        value={str}
        placeholder={field.placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** Safe per-breakpoint overrides: preset tokens only, no arbitrary CSS. */
function ResponsiveGroup({
  value,
  onChange,
}: {
  value: Record<string, unknown>;
  onChange: (v: Record<string, unknown>) => void;
}) {
  const set = (bp: string, key: string, v: unknown) => {
    const current =
      value[bp] && typeof value[bp] === 'object' ? (value[bp] as Record<string, unknown>) : {};
    const next = { ...current, [key]: v };
    if (key === 'columns' && (v === '' || v === 'inherit')) delete next.columns;
    if (key === 'align' && v === 'inherit') delete next.align;
    const bps = { ...value, [bp]: next };
    if (Object.keys(next).length === 0) delete bps[bp];
    onChange(bps);
  };
  return (
    <div className="wb-prop-group">
      <h4>响应式</h4>
      <p className="wb-hint">断点仅覆盖预设 token；桌面端为继承基准。</p>
      {(['desktop', 'tablet', 'mobile'] as const).map((bp) => {
        const cur =
          value[bp] && typeof value[bp] === 'object' ? (value[bp] as Record<string, unknown>) : {};
        return (
          <div key={bp} className="wb-responsive-row">
            <strong>{bp === 'desktop' ? '桌面' : bp === 'tablet' ? '平板' : '手机'}</strong>
            <select
              className="input"
              aria-label={`${bp} 列数`}
              value={String(cur.columns ?? 'inherit')}
              onChange={(e) =>
                set(bp, 'columns', e.target.value === 'inherit' ? '' : Number(e.target.value))
              }
            >
              {['inherit', '1', '2', '3', '4'].map((v) => (
                <option key={v} value={v}>
                  {v === 'inherit' ? '继承' : `${v} 列`}
                </option>
              ))}
            </select>
            <select
              className="input"
              aria-label={`${bp} 对齐`}
              value={String(cur.align ?? 'inherit')}
              onChange={(e) => set(bp, 'align', e.target.value)}
            >
              {['inherit', 'left', 'center', 'right'].map((v) => (
                <option key={v} value={v}>
                  {v === 'inherit' ? '继承' : v}
                </option>
              ))}
            </select>
            <label className="wb-check">
              <input
                type="checkbox"
                checked={cur.visible !== false}
                onChange={(e) => set(bp, 'visible', e.target.checked)}
              />{' '}
              显示
            </label>
          </div>
        );
      })}
    </div>
  );
}

/** P18-B controlled free positioning: bounded numbers, no raw CSS input. */
function PositionGroup({
  value,
  onChange,
}: {
  value: Record<string, unknown>;
  onChange: (v: Record<string, unknown>) => void;
}) {
  const set = (bp: string, patch: Record<string, unknown>) => {
    const current =
      value[bp] && typeof value[bp] === 'object' && !Array.isArray(value[bp])
        ? (value[bp] as Record<string, unknown>)
        : {};
    const next = { ...value, [bp]: { ...current, ...patch } };
    onChange(next);
  };
  const clamp = (raw: string): number => {
    const n = Number(raw);
    if (!Number.isFinite(n)) return 0;
    return Math.max(-100, Math.min(100, Math.round(n)));
  };
  return (
    <div className="wb-prop-group">
      <h4>自由定位</h4>
      <p className="wb-hint">坐标限制在 -100 至 100；仅写入预设 token，不写入原始 CSS。</p>
      {(['desktop', 'tablet', 'mobile'] as const).map((bp) => {
        const cur =
          value[bp] && typeof value[bp] === 'object' && !Array.isArray(value[bp])
            ? (value[bp] as Record<string, unknown>)
            : {};
        return (
          <div key={bp} className="wb-responsive-row">
            <strong>{bp === 'desktop' ? '桌面' : bp === 'tablet' ? '平板' : '手机'}</strong>
            <label className="wb-check">
              <input
                type="checkbox"
                checked={cur.enabled === true}
                onChange={(e) => set(bp, { enabled: e.target.checked })}
              />{' '}
              启用
            </label>
            <input
              className="input"
              type="number"
              min={-100}
              max={100}
              aria-label={`${bp} 水平偏移`}
              value={typeof cur.x === 'number' ? cur.x : 0}
              onChange={(e) => set(bp, { x: clamp(e.target.value), enabled: true })}
            />
            <input
              className="input"
              type="number"
              min={-100}
              max={100}
              aria-label={`${bp} 垂直偏移`}
              value={typeof cur.y === 'number' ? cur.y : 0}
              onChange={(e) => set(bp, { y: clamp(e.target.value), enabled: true })}
            />
          </div>
        );
      })}
    </div>
  );
}

export function PropertiesPanel({
  block,
  theme,
  onChange,
  onThemeChange,
}: {
  block: Block | null;
  theme: ThemeTokens;
  onChange: (props: Record<string, unknown>) => void;
  onThemeChange: (tokens: ThemeTokens) => void;
}) {
  const [picker, setPicker] = useState<PickerState>(null);
  const spec = block ? SPEC_BY_TYPE[block.type] : undefined;

  function applyPick(field: FieldDef, ids: string[]) {
    const v =
      field.kind === 'products'
        ? ids
        : field.kind === 'product'
          ? (ids[0] ?? '')
          : field.kind === 'image' && !isMultiImageField(field)
            ? (ids[0] ?? '')
            : ids;
    onChange({ ...(block?.props ?? {}), [field.key]: v });
    setPicker(null);
  }

  if (!block || !spec) {
    return (
      <aside className="wb-panel wb-props">
        <div className="wb-panel-head">网站主题</div>
        <div className="wb-panel-body">
          <p className="wb-hint">选中一个区块以编辑其属性。此处可设置网站整体主题。</p>
          <ThemeForm theme={theme} onChange={onThemeChange} />
        </div>
      </aside>
    );
  }

  const props = block.props ?? {};
  const responsive =
    props.responsive && typeof props.responsive === 'object'
      ? (props.responsive as Record<string, unknown>)
      : {};
  const position =
    props.position && typeof props.position === 'object' && !Array.isArray(props.position)
      ? (props.position as Record<string, unknown>)
      : {};
  return (
    <aside className="wb-panel wb-props">
      <div className="wb-panel-head">
        <span>{spec.label}</span>
        <span className="wb-panel-tag">{block.type}</span>
      </div>
      <div className="wb-panel-body">
        <p className="wb-hint">{spec.description}</p>
        {GROUPS.map((group) => {
          const fields = spec.fields.filter((f) => groupOf(f) === group.key);
          if (fields.length === 0) return null;
          return (
            <div className="wb-prop-group" key={group.key}>
              <h4>{group.label}</h4>
              {fields.map((f) => (
                <FieldRow
                  key={f.key}
                  field={f}
                  value={props[f.key]}
                  onChange={(v) => onChange({ ...props, [f.key]: v })}
                  onPick={(field) => setPicker({ field, multiple: isMultiField(field) })}
                />
              ))}
            </div>
          );
        })}
        <ResponsiveGroup
          value={responsive}
          onChange={(v) => onChange({ ...props, responsive: v })}
        />
        <PositionGroup value={position} onChange={(v) => onChange({ ...props, position: v })} />
        <div className="wb-panel-divider" />
        <ThemeForm theme={theme} onChange={onThemeChange} compact />
      </div>
      {picker && (
        <>
          {picker.field.kind === 'product' || picker.field.kind === 'products' ? (
            <ProductPicker
              open
              multiple={picker.multiple}
              selected={
                picker.field.kind === 'products'
                  ? ((props[picker.field.key] as string[]) ?? [])
                  : typeof props[picker.field.key] === 'string'
                    ? [props[picker.field.key] as string]
                    : []
              }
              onClose={() => setPicker(null)}
              onConfirm={(ids) => applyPick(picker.field, ids)}
              onCreateProduct={() => {
                window.open('/dashboard/products/new', '_blank');
              }}
            />
          ) : (
            <ImagePicker
              open
              multiple={picker.multiple}
              selected={
                Array.isArray(props[picker.field.key])
                  ? (props[picker.field.key] as string[])
                  : typeof props[picker.field.key] === 'string'
                    ? [props[picker.field.key] as string]
                    : []
              }
              onClose={() => setPicker(null)}
              onConfirm={(ids) => applyPick(picker.field, ids)}
            />
          )}
        </>
      )}
    </aside>
  );
}

function isMultiField(f: FieldDef): boolean {
  return (
    f.kind === 'products' || f.kind === 'images' || (f.kind === 'image' && isMultiImageField(f))
  );
}
function isMultiImageField(f: FieldDef): boolean {
  return f.key === 'fileIds';
}

function ThemeForm({
  theme,
  onChange,
  compact,
}: {
  theme: ThemeTokens;
  onChange: (t: ThemeTokens) => void;
  compact?: boolean;
}) {
  const colorKeys: Array<keyof ThemeTokens> = ['brand', 'accent', 'bg', 'fg', 'muted'];
  return (
    <div className="wb-theme-form">
      <strong className="wb-subhead">主题设置</strong>
      {!compact && <p className="wb-hint">主题保存在网站级别，所有区块共用</p>}
      {colorKeys.map((k) => (
        <div className="wb-field" key={k}>
          <label>{THEME_FIELD_LABELS[k]}</label>
          <div className="wb-color-row">
            <input
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(theme[k] ?? '') ? theme[k] : '#8b6cff'}
              onChange={(e) => onChange({ ...theme, [k]: e.target.value })}
            />
            <input
              className="input"
              value={theme[k] ?? ''}
              onChange={(e) => onChange({ ...theme, [k]: e.target.value })}
            />
          </div>
        </div>
      ))}
      <div className="wb-field">
        <label>{THEME_FIELD_LABELS.radius}</label>
        <select
          className="input"
          value={theme.radius ?? '10px'}
          onChange={(e) => onChange({ ...theme, radius: e.target.value })}
        >
          {['4px', '8px', '10px', '14px', '20px'].map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <div className="wb-field">
        <label>{THEME_FIELD_LABELS.font}</label>
        <select
          className="input"
          value={theme.font ?? 'system'}
          onChange={(e) => onChange({ ...theme, font: e.target.value })}
        >
          {FONT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
