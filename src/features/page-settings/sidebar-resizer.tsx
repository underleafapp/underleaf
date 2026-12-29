import { useRef } from 'react';
import { setSidebarWidth, SIDEBAR_WIDTH, type SidebarSide } from './sidebar-side';

/**
 * The side panel's inner edge, dragged to make the panel wider or narrower, as a native split view's divider is.
 * Arrow keys move it too; a double-click puts it back to the standard width. `onResizing` is told while a drag
 * runs, so whatever eases with the panel follows the pointer at once instead.
 */
export function SidebarResizer({ side, width, onResizing }: { side: SidebarSide; width: number; onResizing: (resizing: boolean) => void }) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const toward = side === 'right' ? -1 : 1;
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={SIDEBAR_WIDTH.min}
      aria-valuemax={SIDEBAR_WIDTH.max}
      aria-valuenow={width}
      tabIndex={0}
      data-no-drag
      className="group absolute inset-y-0 z-40 w-2 cursor-col-resize outline-none print:hidden"
      style={side === 'right' ? { right: width - 4 } : { left: width - 4 }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width };
        onResizing(true);
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        setSidebarWidth(drag.current.width + (event.clientX - drag.current.x) * toward);
      }}
      onPointerUp={() => { drag.current = null; onResizing(false); }}
      onPointerCancel={() => { drag.current = null; onResizing(false); }}
      onDoubleClick={() => setSidebarWidth(SIDEBAR_WIDTH.default)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 40 : 10;
        if (event.key === 'ArrowLeft') setSidebarWidth(width - step * toward);
        else if (event.key === 'ArrowRight') setSidebarWidth(width + step * toward);
        else return;
        event.preventDefault();
      }}
    >
      <span aria-hidden className="pointer-events-none mx-auto block h-full w-px bg-transparent transition-colors group-hover:bg-line-strong group-focus-visible:bg-brand" />
    </div>
  );
}
