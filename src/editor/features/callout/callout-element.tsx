import * as React from 'react';

import { PlateElement, useEditorRef } from 'platejs/react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CALLOUT_ICON_OPTIONS, resolveCalloutIcon, resolveCalloutId } from '@underleaf/document-export/callout-icons';
import {
  CALLOUT_VARIANT_ICONS,
  CALLOUT_VARIANT_OPTIONS,
  CALLOUT_VARIANTS,
  calloutIconOf,
  calloutVariantOf,
  type CalloutVariant,
} from '@underleaf/document-export/callout-colors';
import { cn } from '@/lib/utils';
import { holdCaretUntilPainted } from '@/components/editor/hold-caret';


export function CalloutElement({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();
  const [open, setOpen] = React.useState(false);

  const selectIcon = (iconId: string) => {
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ icon: iconId }, { at: currentPath });
    }
    setOpen(false);
  };

  // Picking a style sets its color and its usual icon in one step; a hand-picked fill gives way to it.
  const selectVariant = (variant: CalloutVariant) => {
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ variant, icon: CALLOUT_VARIANT_ICONS[variant] }, { at: currentPath });
      editorRef.tf.unsetNodes('backgroundColor', { at: currentPath });
    }
    setOpen(false);
  };

  const IconComponent = resolveCalloutIcon(calloutIconOf(element));
  const title = typeof element.title === 'string' ? element.title.trim() : '';
  const activeIconId = resolveCalloutId(calloutIconOf(element));
  const activeVariant = calloutVariantOf(element, activeIconId);
  const activePalette = CALLOUT_VARIANTS[activeVariant];
  const customBackground = typeof element.backgroundColor === 'string' && element.backgroundColor.trim()
    ? element.backgroundColor
    : undefined;

  const iconMenu = (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-auto select-none p-0 rounded inline-flex items-center justify-center shrink-0 transition-colors hover:bg-muted-foreground/15"
          // Print's icon: 1.15em wide, centered on the first line.
          style={{ width: '1.15em', minWidth: 0, height: 'calc(var(--ul-leading, 1.4) * 1em)', color: `var(--ul-callout-${activeVariant}-accent, ${activePalette.accent})` }}
          aria-label="Change callout style or icon"
          contentEditable={false}
          data-plate-prevent-deselect
          data-plate-prevent-unselect
        >
          <IconComponent size="1.15em" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side="bottom"
        className="grid w-52 grid-cols-4 gap-1 p-1.5"
      >
        <div className="col-span-4 px-1 pt-0.5 pb-1 text-2xs font-medium text-muted-foreground">Style</div>
        <div className="col-span-4 mb-1 grid grid-cols-3 gap-1 border-b border-border/60 pb-1.5">
          {CALLOUT_VARIANT_OPTIONS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={activeVariant === id && !customBackground}
              className={cn('flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs transition-colors hover:bg-muted', activeVariant === id && !customBackground && 'bg-muted font-medium')}
              onClick={() => selectVariant(id)}
            >
              <span aria-hidden="true" className="size-3 shrink-0 rounded-sm border-l-2" style={{ backgroundColor: CALLOUT_VARIANTS[id].fill, borderColor: CALLOUT_VARIANTS[id].accent }} />
              {label}
            </button>
          ))}
        </div>
        <div className="col-span-4 px-1 pb-1 text-2xs font-medium text-muted-foreground">Icon</div>
        {CALLOUT_ICON_OPTIONS.map((item) => {
          const ItemIcon = item.icon;
          const isSelected = activeIconId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={item.label}
              aria-label={item.label}
              className={cn(
                'flex size-9 items-center justify-center rounded-md p-1.5 transition-colors hover:bg-muted text-muted-foreground hover:text-foreground',
                isSelected && 'bg-accent text-accent-foreground ring-1 ring-border font-medium'
              )}
              onClick={() => selectIcon(item.id)}
            >
              <ItemIcon className="size-4" />
            </button>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <PlateElement
      className={cn('my-1.5 flex rounded-md px-3 py-2.5 text-foreground', className)}
      editor={editor}
      element={element}
      style={{
        // The print fill and edge (print CSS retints both on dark paper), so the page matches the PDF.
        backgroundColor: customBackground ?? `var(--ul-callout-${activeVariant}-fill, ${activePalette.fill})`,
        borderLeftColor: `var(--ul-callout-${activeVariant}-accent, ${activePalette.accent})`,
      }}
      attributes={{
        ...attributes,
        'data-plate-open-context-menu': true,
        onClick: (event: React.MouseEvent<HTMLElement>) => {
          if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || editorRef.api.isReadOnly()) return;
          const target = event.target;
          if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
          if (target.closest('button, [data-callout-body]')) return;
          const path = editorRef.api.findPath(element);
          const start = path && editorRef.api.start(path);
          if (!start) return;
          editorRef.tf.select(start);
          editorRef.tf.focus();
          holdCaretUntilPainted(editorRef);
        },
      }}
      {...props}
    >
      {/* Print's layout: the icon in a narrow first column beside the body, or, with a title, inside the
          title line, leaving the first column empty so the title and the body share one left edge. */}
      <div className="flex w-full items-start">
        {title ? <span aria-hidden="true" contentEditable={false} /> : iconMenu}
        <div className="w-full min-w-0">
          {title ? (
            // The title is a block setting (Markdown `title="…"`), shown as print shows it.
            <div contentEditable={false} className="ul-callout-title select-none font-semibold" style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: '0.25em' }}>
              {iconMenu}
              <span>{title}</span>
            </div>
          ) : null}
          <div data-callout-body>{children}</div>
        </div>
      </div>
    </PlateElement>
  );
}
