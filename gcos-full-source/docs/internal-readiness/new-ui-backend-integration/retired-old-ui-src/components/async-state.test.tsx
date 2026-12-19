import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AsyncEmpty, AsyncError, AsyncLoading } from './async-state';

describe('shared async state components', () => {
  it('renders an accessible loading state', () => {
    const html = renderToStaticMarkup(React.createElement(AsyncLoading, { label: '订单加载中…' }));
    expect(html).toContain('role="status"');
    expect(html).toContain('spinner');
    expect(html).toContain('订单加载中…');
  });

  it('renders an error with an optional retry button', () => {
    const retry = vi.fn();
    const html = renderToStaticMarkup(
      React.createElement(AsyncError, {
        message: '加载失败',
        onRetry: retry,
        retryLabel: '再试一次',
      }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('加载失败');
    expect(html).toContain('再试一次');
  });

  it('omits the retry button when no handler is supplied', () => {
    const html = renderToStaticMarkup(React.createElement(AsyncError, { message: '无重试' }));
    expect(html).not.toContain('<button');
  });

  it('renders an empty state with hint text', () => {
    const html = renderToStaticMarkup(
      React.createElement(AsyncEmpty, {
        message: '暂无订单',
        hint: '请调整筛选条件后重试',
      }),
    );
    expect(html).toContain('暂无订单');
    expect(html).toContain('请调整筛选条件后重试');
  });
});
