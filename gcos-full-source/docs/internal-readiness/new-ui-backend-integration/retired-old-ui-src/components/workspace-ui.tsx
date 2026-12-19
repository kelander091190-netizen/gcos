/**
 * Phase 19A — shared workspace presentation primitives.
 *
 * Pure presentation only: no data fetching, no auth decisions, no business
 * rules. Every component renders values supplied by the caller, so pages keep
 * their existing API/permission semantics untouched. The goal is consistent
 * first-screen density and professional empty states across back offices.
 */
import React from 'react';
import { IconSearch } from './icons';

type Tone = 'default' | 'brand' | 'blue' | 'mint' | 'amber' | 'red';

export function WorkspaceIntro({
  eyebrow,
  title,
  lede,
  actions,
}: {
  eyebrow?: string;
  title: string;
  lede?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="p19a-intro">
      <div className="p19a-intro-main">
        {eyebrow ? <span className="p19a-eyebrow">{eyebrow}</span> : null}
        <h1>{title}</h1>
        {lede ? <p className="p19a-lede">{lede}</p> : null}
      </div>
      {actions ? <div className="p19a-intro-actions">{actions}</div> : null}
    </div>
  );
}

export function WorkspaceOverview({
  items,
}: {
  items: Array<{ label: string; value: React.ReactNode; sub?: string; tone?: Tone }>;
}) {
  if (!items.length) return null;
  return (
    <div className="p19a-overview">
      {items.map((it) => (
        <div className="p19a-kpi" key={it.label}>
          <div className="p19a-kpi-label">{it.label}</div>
          <div
            className={`p19a-kpi-value${it.tone && it.tone !== 'default' ? ` tone-${it.tone}` : ''}`}
          >
            {it.value}
          </div>
          {it.sub ? <div className="p19a-kpi-sub">{it.sub}</div> : null}
        </div>
      ))}
    </div>
  );
}

export function WorkspaceEmpty({
  title = '暂无数据',
  description,
  actions,
}: {
  title?: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="p19a-empty" role="status">
      <div className="p19a-empty-ico" aria-hidden="true">
        <IconSearch size={22} />
      </div>
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {actions ? <div className="p19a-empty-actions">{actions}</div> : null}
    </div>
  );
}

export function WorkspaceGuide({ children }: { children: React.ReactNode }) {
  return (
    <div className="p19a-guide">
      <span className="p19a-guide-ico" aria-hidden="true">
        <IconSearch size={16} />
      </span>
      <div>{children}</div>
    </div>
  );
}
