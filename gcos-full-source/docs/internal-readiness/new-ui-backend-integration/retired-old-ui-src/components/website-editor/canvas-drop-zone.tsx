'use client';

/**
 * W3 canvas drop zone: HTML5 drop between top-level draft_blocks only.
 * It never owns data: type drops call addBlock(type,index), layer drops call
 * moveBlockToIndex(from,to), both routed through the single editor commit().
 */
import { Fragment, useState } from 'react';
import type { Block, BlockType } from '../../lib/website-blocks';

export function CanvasDropZone({
  blocks,
  children,
  onAdd,
  onReorder,
  onKeyboardDrop,
}: {
  blocks: Block[];
  children: React.ReactNode[];
  onAdd: (type: BlockType, index: number) => void;
  onReorder: (from: number, to: number) => void;
  /** P18-C: keyboard equivalent of dropping a selected block at this slot. */
  onKeyboardDrop?: (index: number) => void;
}) {
  const [over, setOver] = useState<number | null>(null);

  function accept(e: React.DragEvent, index: number) {
    e.preventDefault();
    e.stopPropagation();
    const type = e.dataTransfer.getData('application/x-gcos-block-type');
    const raw = e.dataTransfer.getData('text/plain');
    setOver(null);
    if (type) {
      onAdd(type, index);
      return;
    }
    if (raw !== '') {
      const from = Number(raw);
      if (!Number.isInteger(from) || from < 0 || from >= blocks.length) return;
      // Moving forward: the original slot is removed before the target insert.
      const to = from < index ? index - 1 : index;
      if (to !== from) onReorder(from, to);
    }
  }

  function slot(index: number) {
    return (
      <div
        key={`slot-${index}`}
        className={`wb-drop-slot ${over === index ? 'on' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={`在第 ${index + 1} 个位置插入区块`}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (over !== index) setOver(index);
        }}
        onDragLeave={() => {
          if (over === index) setOver(null);
        }}
        onDrop={(e) => accept(e, index)}
        onClick={() => setOver(index)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setOver(null);
            return;
          }
          if ((e.key === 'Enter' || e.key === ' ') && onKeyboardDrop) {
            e.preventDefault();
            e.stopPropagation();
            setOver(index);
            onKeyboardDrop(index);
          }
        }}
      />
    );
  }

  return (
    <div className="wb-drop-root" onDragOver={(e) => e.preventDefault()}>
      {blocks.map((b, i) => (
        <Fragment key={b.id ?? i}>
          {slot(i)}
          {children[i]}
        </Fragment>
      ))}
      {slot(blocks.length)}
    </div>
  );
}
