import { describe, expect, it } from 'vitest';

import { rangeSelectionIds } from '../tree';
import { initialSessionState, sessionReducer, type SessionState } from '../session';
import { validateBlocks } from '../validate';
import type { BlockNode, PageDoc } from '../types';

const n = (id: string, type = 'text', children?: BlockNode[], visible?: boolean): BlockNode => ({
  id,
  type,
  props: visible === undefined ? {} : { visible },
  ...(children ? { children } : {}),
});

const tree = (): BlockNode[] => [
  n('a', 'container', [n('a1'), n('a2', 'container', [n('a21')])]),
  n('b'),
  n('hidden', 'container', [n('h1')], false),
  n('c'),
];

const page: PageDoc = {
  id: 'p1',
  slug: 'home',
  title: 'Home',
  isHome: true,
  status: 'draft',
  blocks: tree(),
};

function state(): SessionState {
  return sessionReducer(initialSessionState, {
    type: 'LOAD_OK',
    site: { id: 's1', name: 'S', slug: 's', status: 'draft', hasRelease: false },
    pages: [page],
    activePageId: 'p1',
    theme: {},
    source: 'live',
  });
}

describe('Phase30 30.4 professional visual editing', () => {
  it('selects a forward and reverse visible range over a nested tree', () => {
    const expected = ['a1', 'a2', 'a21', 'b', 'c'];
    expect(rangeSelectionIds(tree(), 'a1', 'c')).toEqual(expected);
    expect(rangeSelectionIds(tree(), 'c', 'a1')).toEqual(expected);
  });

  it('excludes hidden branches and falls back to target when anchor is missing', () => {
    expect(rangeSelectionIds(tree(), 'b', 'c')).toEqual(['b', 'c']);
    expect(rangeSelectionIds(tree(), 'h1', 'c')).toEqual(['c']);
    expect(rangeSelectionIds(tree(), null, 'a21')).toEqual(['a21']);
    expect(rangeSelectionIds(tree(), 'deleted', 'a21')).toEqual(['a21']);
  });

  it('keeps the anchor for range selection and separates it from additive toggle', () => {
    let s = state();
    s = sessionReducer(s, { type: 'SELECT', ids: ['a1'], anchor: 'a1' });
    expect(s.selectionAnchor).toBe('a1');

    const ranged = rangeSelectionIds(tree(), s.selectionAnchor, 'b');
    s = sessionReducer(s, { type: 'SELECT', ids: ranged, anchor: s.selectionAnchor });
    expect(s.selection).toEqual(['a1', 'a2', 'a21', 'b']);
    expect(s.selectionAnchor).toBe('a1');

    // additive: toggle a2 off only; range anchor stays valid
    s = sessionReducer(s, { type: 'SELECT', ids: s.selection.filter((id) => id !== 'a2'), anchor: 'a1' });
    expect(s.selection).toEqual(['a1', 'a21', 'b']);
    expect(s.selectionAnchor).toBe('a1');
  });

  it('cleans the anchor on page switch, deletion, undo and reload', () => {
    let s = state();
    // create a real edit-history entry so UNDO/REDO have something to restore
    s = sessionReducer(s, { type: 'SET_PROPS', id: 'b', patch: { title: 'edited' } });
    s = sessionReducer(s, { type: 'SELECT', ids: ['a1'], anchor: 'a1' });
    expect(s.selectionAnchor).toBe('a1');

    expect(sessionReducer(s, { type: 'SET_PAGE', pageId: 'other' }).selectionAnchor).toBeNull();
    expect(sessionReducer(s, { type: 'REMOVE', id: 'a1' }).selectionAnchor).toBeNull();
    const undone = sessionReducer(s, { type: 'UNDO' });
    expect(undone.selectionAnchor).toBeNull();
    expect(sessionReducer(undone, { type: 'REDO' }).selectionAnchor).toBeNull();
    expect(sessionReducer(s, { type: 'PAGE_SERVER_SYNC', pageId: 'p1', blocks: tree() }).selectionAnchor).toBeNull();

    const invalid = sessionReducer(s, { type: 'SELECT', ids: ['a21'], anchor: 'deleted' });
    expect(invalid.selectionAnchor).toBeNull();
    expect(invalid.selection).toEqual(['a21']);
  });

  it('commits one undoable, bounded per-device position edit and rejects unsafe payloads', () => {
    let s = state();
    s = sessionReducer(s, { type: 'SELECT', ids: ['b'], anchor: 'b' });
    s = sessionReducer(s, {
      type: 'SET_POSITION',
      id: 'b',
      device: 'desktop',
      patch: { enabled: true, x: 12.5, y: -24 },
    });
    const block = s.pages[0].blocks.find((item) => item.id === 'b')!;
    expect(block.props.position).toEqual({ desktop: { enabled: true, x: 12.5, y: -24 } });
    expect(s.dirty).toBe(true);
    expect(s.history.past.length).toBe(1);
    expect(validateBlocks(s.pages[0].blocks).filter((issue) => issue.level === 'error')).toEqual([]);

    const undone = sessionReducer(s, { type: 'UNDO' });
    expect(undone.pages[0].blocks.find((item) => item.id === 'b')!.props.position).toBeUndefined();
    expect(sessionReducer(undone, { type: 'REDO' }).pages[0].blocks.find((item) => item.id === 'b')!.props.position).toEqual({
      desktop: { enabled: true, x: 12.5, y: -24 },
    });

    const unsafe: BlockNode[] = [{
      id: 'unsafe',
      type: 'heading',
      props: { position: { desktop: { enabled: true, x: 999, css: 'position:fixed' } } },
    }];
    const errors = validateBlocks(unsafe).filter((issue) => issue.level === 'error').map((issue) => issue.path);
    expect(errors).toContain('blocks.0.props.position.desktop.x');
    expect(errors).toContain('blocks.0.props.position.desktop.css');
  });
});
