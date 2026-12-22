import type { SlateElementProps } from 'platejs/static';

import { BaseCalloutPlugin } from '@platejs/callout';
import { SlateElement } from 'platejs/static';

import { resolveCalloutIcon, resolveCalloutId } from '@/lib/callout-icons';
import { CALLOUT_VARIANTS, calloutVariantOf } from '@/lib/callout-colors';
import { cn } from '@/lib/utils';

import { createCalloutKit } from './callout-feature';

export function CalloutElementStatic({
  children,
  className,
  ...props
}: SlateElementProps) {
  const IconComponent = resolveCalloutIcon(props.element.icon);
  const palette = CALLOUT_VARIANTS[calloutVariantOf(props.element, resolveCalloutId(props.element.icon))];
  const customBackground = typeof props.element.backgroundColor === 'string'
    ? props.element.backgroundColor
    : undefined;

  return (
    <SlateElement
      className={cn('my-1 flex rounded-sm border-l-[3px] bg-muted p-4 pl-3', className)}
      style={{
        padding: 16, borderRadius: 4, margin: '4px 0',
        backgroundColor: customBackground ?? palette.fill,
        borderLeftColor: palette.accent,
      }}
      {...props}
    >
      <div className="flex w-full gap-2 rounded-md items-start" style={{ display: "flex", width: "100%", gap: 8, alignItems: "flex-start" }}>
        <div className="size-6 select-none flex items-center justify-center shrink-0" style={{ width: 24, height: 24, flexShrink: 0, color: palette.accent }}>
          <span data-plate-prevent-deserialization className="inline-flex items-center justify-center">
            <IconComponent className="size-4.5" size={18} />
          </span>
        </div>
        <div className="w-full">
          {typeof props.element.title === 'string' && props.element.title.trim() ? (
            <div style={{ fontWeight: 600, marginBottom: 4 }}>{props.element.title.trim()}</div>
          ) : null}
          {children}
        </div>
      </div>
    </SlateElement>
  );
}

/** Static Plate plugin factory for HTML, PDF, and other read-only surfaces. */
export const createStaticCalloutKit = () =>
  createCalloutKit(BaseCalloutPlugin, CalloutElementStatic);
