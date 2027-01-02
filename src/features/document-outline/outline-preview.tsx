import { useLayoutEffect, useRef } from 'react';

import { findOutlineTarget } from './outline';

const MAX_W = 260;
const MAX_H = 190;

export interface OutlinePreviewAnchor {
  url: string;
  /** Viewport box of the hovered row. */
  top: number;
  height: number;
  right: number;
}

/**
 * A small copy of a drawn block (image, diagram, chart, graph, drawing) beside
 * the outline row being hovered. It clones the block's rendered DOM, so it is
 * exactly what the page shows, and scales it down to fit.
 */
export function OutlinePreview({ anchor }: { anchor: OutlinePreviewAnchor }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const host = box.current;
    const holder = inner.current;
    const source = findOutlineTarget(anchor.url);
    if (!host || !holder || !source) {
      if (host) host.style.display = 'none';
      return;
    }
    host.style.display = '';
    const rect = source.getBoundingClientRect();
    const clone = source.cloneNode(true) as HTMLElement;
    clone.removeAttribute('id');
    for (const node of clone.querySelectorAll('[id]')) node.removeAttribute('id');
    for (const node of clone.querySelectorAll('[contenteditable]')) node.setAttribute('contenteditable', 'false');
    for (const node of clone.querySelectorAll('[data-underleaf-ui], [role="toolbar"]')) node.remove();
    // Canvases do not survive cloning: paint them across.
    const from = source.querySelectorAll('canvas');
    clone.querySelectorAll('canvas').forEach((canvas, index) => {
      const original = from[index];
      if (original) canvas.getContext('2d')?.drawImage(original, 0, 0);
    });
    const width = Math.max(rect.width, 1);
    const height = Math.max(rect.height, 1);
    const scale = Math.min(1, MAX_W / width, MAX_H / height);
    clone.style.width = `${width}px`;
    clone.style.margin = '0';
    clone.style.pointerEvents = 'none';
    holder.replaceChildren(clone);
    holder.style.width = `${width}px`;
    holder.style.height = `${height}px`;
    holder.style.transform = `scale(${scale})`;
    host.style.width = `${width * scale}px`;
    host.style.height = `${height * scale}px`;
    const maxTop = window.innerHeight - height * scale - 24 - 16;
    host.parentElement!.style.top = `${Math.max(12, Math.min(anchor.top + anchor.height / 2 - (height * scale) / 2 - 8, maxTop))}px`;
  }, [anchor.url, anchor.top, anchor.height]);

  return (
    <div
      aria-hidden
      className="outline-preview pointer-events-none fixed z-50 rounded-lg border border-line bg-background p-2 animate-in fade-in-0 zoom-in-95 duration-100 motion-reduce:animate-none"
      style={{ left: anchor.right + 12, top: anchor.top }}
    >
      <div ref={box} className="relative overflow-hidden rounded-sm bg-white">
        <div ref={inner} className="absolute top-0 left-0 origin-top-left" />
      </div>
    </div>
  );
}
