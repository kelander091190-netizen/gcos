'use client';

/** Left sidebar: categorized W3 block library + recursive layer tree. */
import { useState } from 'react';
import type { Block, BlockType } from '../../lib/website-blocks';
import { BLOCK_SCHEMAS, W3_BLOCK_CATEGORIES, SCHEMA_BY_TYPE } from '../../lib/website-blocks';

export function BlockLibrary({
  blocks,
  selectedId,
  selectedIds = [],
  onAdd,
  onAddTo,
  onSelect,
  onMove,
  onReorder,
  onDuplicate,
  onDelete,
  hiddenIds,
  lockedIds,
  expandedIds,
  onToggleHidden,
  onToggleLocked,
  onToggleExpanded,
}: {
  blocks: Block[];
  selectedId: string | null;
  selectedIds?: readonly string[];
  onAdd: (type: BlockType, index?: number) => void;
  /** W3: add a child into a container by id (bounded depth enforced in editor). */
  onAddTo: (type: BlockType, parentId: string) => void;
  onSelect: (id: string, additive?: boolean) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  /** W3: HTML5 drag-and-drop reorder of top-level draft_blocks indices. */
  onReorder: (fromIndex: number, toIndex: number) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  hiddenIds: Set<string>;
  lockedIds: Set<string>;
  expandedIds: Set<string>;
  onToggleHidden: (id: string) => void;
  onToggleLocked: (id: string) => void;
  onToggleExpanded: (id: string) => void;
}) {
  // Drag feedback is UI-only. Mutations always go through editor.commit().
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const resetDrag = () => {
    setDragIndex(null);
    setOverIndex(null);
  };

  function listItems(items: Block[], depth = 0, topLevel = true): React.ReactNode {
    return items.map((b, i) => {
      const isSource = topLevel && dragIndex === i;
      const isTarget = topLevel && overIndex === i && dragIndex !== i;
      const isContainer = Boolean(
        SCHEMA_BY_TYPE[b.type]?.container || (b.children ?? []).length > 0,
      );
      const expanded = expandedIds.has(b.id ?? '');
      const hidden = hiddenIds.has(b.id ?? '');
      const locked = lockedIds.has(b.id ?? '');
      return (
        <div key={b.id ?? i} className="wb-layer-item-wrap">
          <div
            className={`wb-layer-item ${b.id === selectedId ? 'on' : ''} ${b.id && selectedIds.includes(b.id) ? 'multi-selected' : ''} ${hidden ? 'is-hidden' : ''} ${locked ? 'is-locked' : ''}`}
            style={{
              paddingLeft: 8 + depth * 14,
              ...(topLevel && !locked ? { cursor: 'grab' } : {}),
              ...(isSource ? { opacity: 0.5 } : {}),
              ...(isTarget ? { outline: '2px dashed #4f8cff', outlineOffset: -2 } : {}),
            }}
            draggable={topLevel}
            onDragStart={
              topLevel && !locked
                ? (e) => {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', String(i));
                    setDragIndex(i);
                  }
                : undefined
            }
            onDragOver={
              topLevel
                ? (e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (overIndex !== i) setOverIndex(i);
                  }
                : undefined
            }
            onDrop={
              topLevel
                ? (e) => {
                    e.preventDefault();
                    const raw = e.dataTransfer.getData('text/plain');
                    const from = raw === '' ? dragIndex : Number(raw);
                    resetDrag();
                    if (from !== null && Number.isInteger(from) && from !== i) onReorder(from, i);
                  }
                : undefined
            }
            onDragEnd={topLevel ? resetDrag : undefined}
            onClick={(e) => b.id && onSelect(b.id, e.shiftKey || e.ctrlKey || e.metaKey)}
            onKeyDown={(e) => {
              if (!b.id || locked) return;
              if (e.key === 'Enter' && (e.shiftKey || e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                onSelect(b.id, true);
                return;
              }
              if (e.altKey && e.key === 'ArrowUp') {
                e.preventDefault();
                onMove(b.id, -1);
              }
              if (e.altKey && e.key === 'ArrowDown') {
                e.preventDefault();
                onMove(b.id, 1);
              }
            }}
            tabIndex={0}
            role="treeitem"
            aria-selected={Boolean(b.id && selectedIds.includes(b.id)) || b.id === selectedId}
            aria-label={`${SCHEMA_BY_TYPE[b.type]?.label ?? b.type} 图层`}
          >
            <button
              className="wb-layer-toggle"
              aria-label={expanded ? '折叠图层' : '展开图层'}
              title={expanded ? '折叠' : '展开'}
              onClick={(e) => {
                e.stopPropagation();
                if (b.id) onToggleExpanded(b.id);
              }}
              disabled={!isContainer}
            >
              {isContainer ? (expanded ? '▾' : '▸') : '·'}
            </button>
            <span className="wb-layer-dot" />
            <span className="wb-layer-name">{SCHEMA_BY_TYPE[b.type]?.label ?? b.type}</span>
            <span className="wb-layer-actions">
              {isContainer && b.id && (
                <button
                  title="向内添加"
                  aria-label="向容器内添加文本"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!locked) onAddTo('text', b.id!);
                  }}
                >
                  ＋
                </button>
              )}
              <button
                title="上移"
                aria-label="上移区块"
                onClick={(e) => {
                  e.stopPropagation();
                  if (b.id && !locked) onMove(b.id, -1);
                }}
              >
                ↑
              </button>
              <button
                title="下移"
                aria-label="下移区块"
                onClick={(e) => {
                  e.stopPropagation();
                  if (b.id && !locked) onMove(b.id, 1);
                }}
              >
                ↓
              </button>
              <button
                title="复制"
                aria-label="复制区块"
                onClick={(e) => {
                  e.stopPropagation();
                  if (b.id && !locked) onDuplicate(b.id);
                }}
              >
                ⧉
              </button>
              <button
                title="隐藏"
                aria-label="切换编辑态隐藏"
                onClick={(e) => {
                  e.stopPropagation();
                  if (b.id) onToggleHidden(b.id);
                }}
              >
                {hidden ? '◌' : '◉'}
              </button>
              <button
                title="锁定"
                aria-label="切换编辑态锁定"
                onClick={(e) => {
                  e.stopPropagation();
                  if (b.id) onToggleLocked(b.id);
                }}
              >
                {locked ? '🔒' : '🔓'}
              </button>
              <button
                title="删除"
                aria-label="删除区块"
                onClick={(e) => {
                  e.stopPropagation();
                  if (b.id && !locked) onDelete(b.id);
                }}
              >
                ✕
              </button>
            </span>
          </div>
          {isContainer &&
            expanded &&
            b.children &&
            b.children.length > 0 &&
            listItems(b.children, depth + 1, false)}
        </div>
      );
    });
  }

  return (
    <aside className="wb-panel wb-library">
      <div className="wb-panel-head">区块库</div>
      <div className="wb-panel-body">
        {W3_BLOCK_CATEGORIES.map((cat) => (
          <div key={cat} className="wb-lib-group">
            <div className="wb-lib-cat">{cat}</div>
            <div className="wb-lib-grid">
              {BLOCK_SCHEMAS.filter((s) => s.category === cat).map((s) => (
                <button
                  key={s.type}
                  className="wb-lib-item"
                  onClick={() => onAdd(s.type)}
                  title={s.type}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'copy';
                    e.dataTransfer.setData('application/x-gcos-block-type', s.type);
                  }}
                >
                  <span className="wb-lib-icon">＋</span>
                  <span className="wb-lib-label">{SCHEMA_BY_TYPE[s.type]?.label ?? s.type}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
        <div className="wb-panel-divider" />
        <div className="wb-lib-cat">页面区块 · {blocks.length}</div>
        {blocks.length === 0 ? (
          <p className="wb-hint">尚未添加区块</p>
        ) : (
          <div className="wb-layer-list" role="tree">
            {listItems(blocks)}
          </div>
        )}
        <p className="wb-hint">提示：拖入库项到画布插入；Alt+↑/↓ 可键盘重排。</p>
      </div>
    </aside>
  );
}
