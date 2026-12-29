import type { ReactNode, Ref } from 'react';
import { AgentEditingVeil } from './agent-editing-veil';
import { mediaResizeHandleVariants, Resizable, ResizeHandle } from './resize-handle';
import { cn } from '@/lib/utils';

interface FrameProps {
  ref: Ref<HTMLElement>;
  className?: string;
  align: unknown;
  readOnly: boolean;
  agentEditing: boolean;
  startSize?: () => number | undefined;
  children: ReactNode;
}

export function FigureFrame({ ref, className, align: value, readOnly, agentEditing, startSize, children }: FrameProps) {
  const align = value === 'left' || value === 'right' ? value : 'center';
  const handle = (direction: 'left' | 'right') => (
    <ResizeHandle className={mediaResizeHandleVariants({ direction })} options={{ direction }} startSize={startSize} />
  );
  return (
    <figure ref={ref} className={cn(className, 'group relative m-0 w-full cursor-default')} contentEditable={false}>
      <AgentEditingVeil active={agentEditing} />
      <Resizable align={align} className="group" options={{ align, maxWidth: '100%', minWidth: 92, readOnly }}>
        {handle('left')}
        {children}
        {handle('right')}
      </Resizable>
    </figure>
  );
}
