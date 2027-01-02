import type { CSSProperties } from 'react';

/** Width and horizontal placement shared by static figure renderers (charts, plots, diagrams, drawings, terminals). */
export function staticFigureStyle(element: Record<string, unknown>): CSSProperties {
  const width = typeof element.width === 'string' && element.width.trim()
    ? element.width
    : typeof element.width === 'number' && Number.isFinite(element.width)
      ? `${element.width}px`
      : undefined;
  const align = element.align === 'left' || element.align === 'right' ? element.align : 'center';
  return {
    ...(width ? { width } : {}),
    maxWidth: '100%',
    marginLeft: align === 'left' ? 0 : 'auto',
    marginRight: align === 'right' ? 0 : 'auto',
  };
}
