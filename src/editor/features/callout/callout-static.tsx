import type { SlateElementProps } from 'platejs/static';

import { BaseCalloutPlugin } from '@platejs/callout';
import { SlateElement } from 'platejs/static';

import { resolveCalloutEmoji, resolveCalloutIcon } from '@/lib/callout-icons';
import { cn } from '@/lib/utils';

import { createCalloutKit } from './callout-feature';

export function CalloutElementStatic({
  children,
  className,
  ...props
}: SlateElementProps) {
  const IconComponent = resolveCalloutIcon(props.element.icon);

  return (
    <SlateElement
      className={cn('my-1 flex rounded-sm bg-muted p-4 pl-3', className)}
      style={{
        backgroundColor: typeof props.element.backgroundColor === 'string' ? props.element.backgroundColor : undefined,
      }}
      {...props}
    >
      <div className="flex w-full gap-2 rounded-md items-start">
        <div className="size-6 select-none flex items-center justify-center text-muted-foreground shrink-0">
          <span data-plate-prevent-deserialization className="inline-flex items-center justify-center">
            <IconComponent className="size-4.5" weight="duotone" />
          </span>
        </div>
        <div className="w-full">{children}</div>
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
  const backgroundColor =
    (props.element.backgroundColor as string) || '#f4f4f5';
  const icon = resolveCalloutEmoji(props.element.icon);

  return (
    <SlateElement {...props}>
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          border: 'none',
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
