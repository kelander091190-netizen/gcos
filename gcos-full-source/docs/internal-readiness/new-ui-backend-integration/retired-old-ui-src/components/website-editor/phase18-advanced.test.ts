import { describe, expect, it } from 'vitest';
import type { Block } from '../../lib/website-blocks';
import {
  flattenBlockIds,
  groupBlocks,
  moveSelectedPosition,
  selectRangeIds,
  setBlockPosition,
  ungroupBlock,
} from './use-editor';

const tree: Block[] = [
  { type: 'header', id: 'a', props: { title: 'A' } },
  {
    type: 'container',
    id: 'p',
    children: [
      { type: 'text', id: 'b', props: { text: 'B' } },
      { type: 'text', id: 'c', props: { text: 'C' } },
    ],
  },
  { type: 'footer', id: 'd', props: { text: 'D' } },
];

describe('Phase18 P18-B advanced W3 editing primitives', () => {
  it('selects an inclusive tree-order range', () => {
    expect(flattenBlockIds(tree)).toEqual(['a', 'p', 'b', 'c', 'd']);
    expect(selectRangeIds(tree, 'b', 'd')).toEqual(['b', 'c', 'd']);
    expect(selectRangeIds(tree, 'd', 'b')).toEqual(['b', 'c', 'd']);
  });

  it('groups only sibling blocks into the existing container schema', () => {
    const result = groupBlocks(tree, ['b', 'c']);
    expect(result.groupId).toMatch(/^b_/);
    expect(result.blocks).toHaveLength(3);
    // The original parent keeps its identity; the new container wraps the
    // selected siblings inside that same recursive tree.
    const originalParent = result.blocks[1];
    expect(originalParent.id).toBe('p');
    expect(originalParent.children).toHaveLength(1);
    const group = originalParent.children?.[0];
    expect(group?.type).toBe('container');
    expect(group?.id).toBe(result.groupId);
    expect(group?.children?.map((b) => b.id)).toEqual(['b', 'c']);
    expect(groupBlocks(tree, ['a', 'b']).groupId).toBeNull();
  });

  it('ungroups back to the original parent position without losing children', () => {
    const grouped = groupBlocks(tree, ['b', 'c']);
    const restored = ungroupBlock(grouped.blocks, grouped.groupId!);
    expect(restored.map((b) => b.id)).toEqual(['a', 'p', 'd']);
    expect(restored[1].children?.map((b) => b.id)).toEqual(['b', 'c']);
  });

  it('clamps free-position coordinates and reuses one mutation path for drag/keyboard', () => {
    const positioned = setBlockPosition(tree, 'a', 'desktop', true, 900, -900);
    expect(positioned[0].props?.position).toMatchObject({
      desktop: { enabled: true, x: 100, y: -100 },
    });
    const nudged = moveSelectedPosition(positioned, ['a'], 'desktop', -110, 105);
    expect(nudged[0].props?.position).toMatchObject({
      desktop: { enabled: true, x: -10, y: 5 },
    });
    expect(moveSelectedPosition(nudged, ['missing'], 'desktop', 1, 1)).toBe(nudged);
  });
});
