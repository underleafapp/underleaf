'use client';

import * as React from 'react';

import type { VariantProps } from 'class-variance-authority';

import {
  type ResizeHandle as ResizeHandlePrimitive,
  Resizable as ResizablePrimitive,
  useResizeHandle,
  useResizeHandleState,
  useResizeHandleValue,
  useResizableValue,
} from '@platejs/resizable';
import { cva } from 'class-variance-authority';

import { cn } from '@/lib/utils';

export const mediaResizeHandleVariants = cva(
  cn(
    'top-0 flex w-3 select-none flex-col justify-center',
    "after:flex after:h-12 after:w-1 after:rounded-full after:bg-foreground/25 after:opacity-0 after:transition-opacity after:duration-150 after:content-['_'] group-hover:after:opacity-100 hover:after:bg-foreground/45"
  ),
  {
    variants: {
      // Handles sit on the block's own edge, so they never overlap the drag
      // handle in the left gutter.
      direction: {
        left: '-left-1.5 items-start',
        right: '-right-1.5 items-end',
      },
    },
  }
);

const resizeHandleVariants = cva('absolute z-40', {
  variants: {
    direction: {
      bottom: 'w-full cursor-row-resize',
      left: 'h-full cursor-col-resize',
      right: 'h-full cursor-col-resize',
      top: 'w-full cursor-row-resize',
    },
  },
});

const ResizeOptionsContext = React.createContext({ align: 'center', minWidth: 92, maxWidth: '100%' as number | string });

export function ResizeHandle({
  className,
  options,
  startSize,
  ...props
}: React.ComponentProps<typeof ResizeHandlePrimitive> &
  VariantProps<typeof resizeHandleVariants> & {
    /** The width a drag starts from when the frame is wider than what it shows (an unsized diagram drawn at its natural size). */
    startSize?: () => number | undefined;
  }) {
  const handleRef = React.useRef<HTMLDivElement>(null);
  const resize = useResizeHandleValue('onResize');
  const start = React.useRef<number | undefined>(undefined);
  // The page is scaled with a transform: the pointer moves in screen pixels, the frame is sized in page pixels.
  const scale = () => {
    const box = handleRef.current?.parentElement;
    return box && box.offsetWidth > 0 ? box.getBoundingClientRect().width / box.offsetWidth || 1 : 1;
  };
  const state = useResizeHandleState({
    ...options,
    onMouseDown: (event) => { start.current = startSize?.(); options?.onMouseDown?.(event); },
    onTouchStart: (event) => { start.current = startSize?.(); options?.onTouchStart?.(event); },
    onResize: (event) => {
      const initialSize = start.current ?? event.initialSize;
      if (event.finished) start.current = undefined;
      resize?.({ ...event, initialSize, delta: event.delta / scale() });
    },
  });
  const resizeHandle = useResizeHandle(state);
  const width = useResizableValue('width');
  const limits = React.useContext(ResizeOptionsContext);
  const align = limits.align;
  const [bounds, setBounds] = React.useState({ width: 92, maximum: 1200 });
  React.useEffect(() => {
    const box = handleRef.current?.parentElement;
    if (!box) return;
    const measure = () => {
      const parentWidth = box.parentElement?.clientWidth || 1200;
      setBounds({ width: Math.round(box.getBoundingClientRect().width), maximum: typeof limits.maxWidth === 'number' ? Math.min(parentWidth, limits.maxWidth) : parentWidth });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [limits.maxWidth]);

  if (state.readOnly) return null;

  return (
    <div
      className={cn(
        resizeHandleVariants({ direction: options?.direction }),
        className
      )}
      data-resizing={state.isResizing}
      {...resizeHandle.props}
      {...props}
      ref={handleRef}
      role="slider"
      tabIndex={0}
      aria-label={`Resize media ${state.direction}`}
      aria-orientation={state.isHorizontal ? 'horizontal' : 'vertical'}
      aria-valuemin={Math.min(limits.minWidth, bounds.maximum)}
      aria-valuemax={bounds.maximum}
      aria-valuenow={typeof width === 'number' ? width : bounds.width}
      onKeyDown={(event) => {
        props.onKeyDown?.(event);
        if (event.defaultPrevented) return;
        const keys = state.isHorizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
        if (!keys.includes(event.key) && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        const box = event.currentTarget.parentElement;
        const current = startSize?.() ?? (state.isHorizontal ? box?.offsetWidth : box?.offsetHeight) ?? 92;
        const maximum = bounds.maximum;
        const minimum = Math.min(limits.minWidth, maximum);
        const next = event.key === 'Home' ? minimum : event.key === 'End' ? maximum
          : current + (event.key === keys[0] ? -1 : 1) * (event.shiftKey ? 1 : 10);
        const delta = (Math.max(minimum, Math.min(maximum, next)) - current) / (state.isHorizontal && align === 'center' ? 2 : 1);
        resize?.({ initialSize: current, delta: ['left', 'top'].includes(state.direction) ? -delta : delta, direction: state.direction, finished: true });
      }}
    />
  );
}

const resizableVariants = cva('', {
  variants: {
    align: {
      center: 'mx-auto',
      left: 'mr-auto',
      right: 'ml-auto',
    },
  },
});

export function Resizable({
  align,
  className,
  ...props
}: React.ComponentProps<typeof ResizablePrimitive> &
  VariantProps<typeof resizableVariants>) {
  return (
    <ResizeOptionsContext value={{ align: props.options?.align ?? align ?? 'center', minWidth: typeof props.options?.minWidth === 'number' ? props.options.minWidth : 92, maxWidth: props.options?.maxWidth ?? '100%' }}>
    <ResizablePrimitive
      {...props}
      className={cn(resizableVariants({ align }), className)}
    />
    </ResizeOptionsContext>
  );
}
