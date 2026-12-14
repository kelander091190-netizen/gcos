import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-client')>();
  return { ...actual, apiGet: vi.fn(), apiPost: vi.fn(), apiPatch: vi.fn(), apiDelete: vi.fn() };
});

import { apiGet, resolveApiBase } from '@/lib/api-client';
import { listSites } from '../api';
import { parsePublishState, parseReleaseSummaries } from '../release-view';
import { BLOCK_SCHEMAS, CONTAINER_TYPES, MAX_DEPTH } from '../registry';
import { deviceFromViewportWidth } from '../responsive';
import { effectiveProps, RENDERED_BLOCK_TYPES } from '../render';
import { insertNode, moveNode } from '../tree';
import type { BlockNode } from '../types';

const node = (id: string, type: string, children?: BlockNode[]): BlockNode => ({
  id,
  type,
  props: {},
  ...(children ? { children } : {}),
});

describe('Phase27 W3 productization gates', () => {
  it('keeps all 54 registered block types renderable by the single renderer', () => {
    expect(BLOCK_SCHEMAS).toHaveLength(54);
    const missing = BLOCK_SCHEMAS.map((s) => s.type).filter(
      (type) => !RENDERED_BLOCK_TYPES.has(type),
    );
    expect(missing).toEqual([]);
  });

  it('merges responsive overrides and honors hidden state', () => {
    const block: BlockNode = {
      id: 'b1',
      type: 'grid',
      props: {
        columns: '3',
        align: 'left',
        responsive: { mobile: { columns: '1', align: 'center', visible: false } },
      },
    };
    const desktop = effectiveProps(block, 'desktop');
    expect(desktop.columns).toBe(3); // 桌面未覆盖时保留源数据，不篡改
    expect(desktop.hidden).toBe(false);

    const mobile = effectiveProps(block, 'mobile');
    expect(mobile.columns).toBe(1);
    expect(mobile.align).toBe('center');
    expect(mobile.hidden).toBe(true);
  });

  it('rejects illegal nested drops and depth overflow', () => {
    const tree = [node('a', 'container', [node('b', 'container', [node('c', 'text')])])];
    const cycle = moveNode(tree, 'a', { parentId: 'b', index: 0 }, CONTAINER_TYPES);
    expect(cycle.ok).toBe(false);
    expect(cycle.reason).toContain('子级');

    const intoText = insertNode(
      tree,
      node('x', 'text'),
      { parentId: 'c', index: 0 },
      CONTAINER_TYPES,
    );
    expect(intoText.ok).toBe(false);
    expect(intoText.reason).toContain('不能容纳子组件');

    let deep = node('l1', 'container');
    for (let i = 2; i <= MAX_DEPTH; i += 1) deep = node(`l${i}`, 'container', [deep]);
    const overflow = insertNode(
      [deep],
      node('tooDeep', 'text'),
      { parentId: 'l1', index: 0 },
      CONTAINER_TYPES,
    );
    expect(overflow.ok).toBe(false);
  });

  it('maps actual viewport widths onto renderer devices', () => {
    expect(deviceFromViewportWidth(390)).toBe('mobile');
    expect(deviceFromViewportWidth(768)).toBe('tablet');
    expect(deviceFromViewportWidth(1440)).toBe('desktop');
    expect(deviceFromViewportWidth(Number.NaN)).toBe('desktop');
  });

  it('parses real backend publish and release fields without inventing versions', () => {
    const pub = parsePublishState(
      {
        status: 'published',
        current_release_id: '01J_RELEASE_CURRENT',
        previous_release_id: '01J_RELEASE_PREVIOUS',
        published_at: '2026-12-11T09:00:00.000Z',
      },
      'fallback-slug',
    );
    expect(pub.published).toBe(true);
    expect(pub.currentReleaseId).toBe('01J_RELEASE_CURRENT');
    expect(pub.previousReleaseId).toBe('01J_RELEASE_PREVIOUS');
    expect(pub.publishedAt).toBe('2026-12-11T09:00:00.000Z');

    const releases = parseReleaseSummaries(
      [
        {
          id: '01J_RELEASE_CURRENT',
          release_no: '7',
          note: '首页改版',
          created_at: '2026-12-11T09:00:00.000Z',
          pages: [{ page_id: 'p1', version_id: 'v7' }],
          theme_snapshot: { brand: '#8b6cff' },
        },
      ],
      '01J_RELEASE_CURRENT',
    );
    expect(releases).toHaveLength(1);
    expect(releases[0].version).toBe('7');
    expect(releases[0].isCurrent).toBe(true);
    expect(releases[0].pages).toEqual([{ pageId: 'p1', versionId: 'v7' }]);
    expect(releases[0].themeSnapshot.brand).toBe('#8b6cff');
  });

  it('P27-FIX-02: server runtime resolves an absolute API base, browser keeps relative', () => {
    // Tests run in Node (no window): with a configured upstream the base must
    // become absolute so RSC fetch(getPublicWebsite) has an origin.
    const prev = process.env.API_UPSTREAM;
    process.env.API_UPSTREAM = 'http://127.0.0.1:3102/';
    expect(resolveApiBase()).toBe('http://127.0.0.1:3102/api/v1');
    delete process.env.API_UPSTREAM;
    expect(resolveApiBase()).toBe('/api/v1'); // fail-closed, no fabricated base
    if (prev !== undefined) process.env.API_UPSTREAM = prev;
  });

  it('P27-FIX-01: listSites accepts the single-object getMine response', async () => {
    const mockedGet = vi.mocked(apiGet);
    // Backend GET /website (getMine) returns ONE website object, not an array.
    mockedGet.mockResolvedValueOnce({
      ok: true,
      request_id: 'p27-fix-01',
      data: { id: 'W1', name: '真实站点', slug: 'real-site', status: 'published' },
    });
    const res = await listSites();
    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error('unexpected failure');
    expect(res.data).toHaveLength(1);
    expect(res.data[0]).toMatchObject({ id: 'W1', slug: 'real-site', status: 'published' });

    // A genuine empty result (null / no website) must still be empty.
    mockedGet.mockResolvedValueOnce({ ok: true, request_id: 'p27-fix-01-empty', data: null });
    const empty = await listSites();
    expect(empty.ok).toBe(true);
    if (!empty.ok) throw new Error('unexpected failure');
    expect(empty.data).toEqual([]);

    // Array shape from other contracts stays supported.
    mockedGet.mockResolvedValueOnce({
      ok: true,
      request_id: 'p27-fix-01-array',
      data: [{ id: 'W2', name: '数组站点', slug: 'array-site', status: 'draft' }],
    });
    const arr = await listSites();
    if (!arr.ok) throw new Error('unexpected failure');
    expect(arr.data).toHaveLength(1);
    expect(arr.data[0].id).toBe('W2');
  });
});
