import type { SlateElementProps } from 'platejs/static';

import { BaseCalloutPlugin } from '@platejs/callout';
import { SlateElement } from 'platejs/static';

import { resolveCalloutEmoji, resolveCalloutIcon, resolveCalloutId } from '@/lib/callout-icons';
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
            <IconComponent className="size-4.5" size={18} weight="duotone" />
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

/**
 * DOCX-compatible callout component using table layout for side-by-side icon
 * and content.
 */
export function CalloutElementDocx({ children, ...props }: SlateElementProps) {
  const palette = CALLOUT_VARIANTS[calloutVariantOf(props.element, resolveCalloutId(props.element.icon))];
  const backgroundColor =
    (props.element.backgroundColor as string) || palette.fill;
  const icon = resolveCalloutEmoji(props.element.icon);

  return (
    <SlateElement {...props}>
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          border: 'none',
          borderLeft: `3px solid ${palette.accent}`,
          backgroundColor,
          borderRadius: '4px',
          marginTop: '4pt',
          marginBottom: '4pt',
        }}
      >
        <tbody>
          <tr>
            <td
              style={{
                width: '30px',
                verticalAlign: 'top',
                padding: '8px 4px 8px 8px',
                border: 'none',
                fontSize: '18px',
                fontFamily:
                  '"Apple Color Emoji", "Segoe UI Emoji", NotoColorEmoji, "Noto Color Emoji", "Segoe UI Symbol", "Android Emoji", EmojiSymbols',
              }}
            >
              <span data-plate-prevent-deserialization>{icon}</span>
            </td>
            <td
              style={{
                verticalAlign: 'top',
                padding: '8px 8px 8px 4px',
                border: 'none',
              }}
            >
              {children}
            </td>
          </tr>
        </tbody>
      </table>
    </SlateElement>
  );
}
