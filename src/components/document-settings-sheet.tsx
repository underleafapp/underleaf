'use client';

import type { ReactNode } from 'react';
import {
  BookOpenIcon,
  PaletteIcon,
  SlidersHorizontalIcon,
  TextAaIcon,
  TextTIcon,
  RulerIcon,
} from '@phosphor-icons/react';

import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuCheckboxItem,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { FONT_CATALOG, resolveFontFamily, DEFAULT_FONT_FAMILY } from '@/lib/fonts';
import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';

export interface DocumentSettingsMenuProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}

const PAPER_SIZES = [
  { id: 'a4', label: 'A4', desc: '210 × 297 mm' },
  { id: 'us-letter', label: 'US Letter', desc: '8.5 × 11 in' },
  { id: 'legal', label: 'Legal', desc: '8.5 × 14 in' },
  { id: 'a5', label: 'A5', desc: '148 × 210 mm' },
  { id: 'b5', label: 'B5', desc: '176 × 250 mm' },
];

const MARGIN_OPTIONS = [
  { id: 'compact', label: 'Compact', desc: '1.5 cm' },
  { id: 'normal', label: 'Normal', desc: '2.5 cm' },
  { id: 'wide', label: 'Wide', desc: '3.5 cm' },
];

const ACCENT_COLORS = [
  { id: '#1d4ed8', name: 'Blue', color: 'bg-blue-600' },
  { id: '#4f46e5', name: 'Indigo', color: 'bg-indigo-600' },
  { id: '#7c3aed', name: 'Violet', color: 'bg-violet-600' },
  { id: '#059669', name: 'Emerald', color: 'bg-emerald-600' },
  { id: '#e11d48', name: 'Rose', color: 'bg-rose-600' },
  { id: '#d97706', name: 'Amber', color: 'bg-amber-600' },
  { id: '#0f172a', name: 'Slate', color: 'bg-slate-900' },
];

export function DocumentSettingsMenu({
  open,
  onOpenChange,
  children,
}: DocumentSettingsMenuProps) {
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing);

  const currentFont = resolveFontFamily(publishing.fontFamily) ?? DEFAULT_FONT_FAMILY;
  const currentPaper = publishing.paperSize || 'a4';
  const currentMargin = publishing.margin || 'normal';
  const currentFontSize = publishing.fontSize || 11;
  const currentLineSpacing = publishing.lineSpacing || 0.65;
  const currentAccent = publishing.accentColor || '#1d4ed8';
  const pageNumbers = publishing.pageNumbers !== false;
  const header = publishing.header === true;
  const footer = publishing.footer !== false;

  const currentPaperLabel = PAPER_SIZES.find((p) => p.id === currentPaper)?.label ?? currentPaper;
  const currentMarginLabel = MARGIN_OPTIONS.find((m) => m.id === currentMargin)?.label ?? currentMargin;
  const currentAccentObj = ACCENT_COLORS.find((c) => c.id === currentAccent);

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      {children ? (
        <DropdownMenuTrigger render={children as any} />
      ) : (
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              title="Document & Typst PDF Settings"
              aria-label="Document settings"
            >
              <SlidersHorizontalIcon className="size-4" />
            </Button>
          }
        />
      )}

      <DropdownMenuContent align="end" className="w-64 p-1.5 shadow-xl">
        <div className="px-2 py-2 flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-primary shrink-0">
            <SlidersHorizontalIcon className="size-3.5" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-xs font-semibold text-foreground truncate">
              Document & PDF Settings
            </span>
            <span className="text-[10px] text-muted-foreground font-normal leading-tight">
              Configure typography, page layout, and Typst compiler options.
            </span>
          </div>
        </div>

        <DropdownMenuSeparator />

        {/* Typography Submenus */}
        <DropdownMenuGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 text-xs">
              <TextAaIcon className="size-3.5 text-muted-foreground shrink-0" />
              <span>Font Family</span>
              <span className="ml-auto text-[11px] text-muted-foreground font-normal truncate max-w-[85px]">
                {currentFont}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56 max-h-72 overflow-y-auto">
              <DropdownMenuRadioGroup
                value={currentFont}
                onValueChange={(val) =>
                  setPublishing((prev) => ({ ...prev, fontFamily: val }))
                }
              >
                {FONT_CATALOG.map((font) => (
                  <DropdownMenuRadioItem key={font.id} value={font.family} className="text-xs">
                    <span className="truncate">{font.family}</span>
                    <span className="ml-auto text-[10px] text-muted-foreground">{font.category}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 text-xs">
              <TextTIcon className="size-3.5 text-muted-foreground shrink-0" />
              <span>Font Size</span>
              <span className="ml-auto text-[11px] text-muted-foreground font-normal">
                {currentFontSize} pt
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-44">
              <DropdownMenuRadioGroup
                value={String(currentFontSize)}
                onValueChange={(val) =>
                  setPublishing((prev) => ({ ...prev, fontSize: Number(val) }))
                }
              >
                <DropdownMenuRadioItem value="9" className="text-xs">9 pt (Compact)</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="10" className="text-xs">10 pt (Small)</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="11" className="text-xs">11 pt (Standard)</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="12" className="text-xs">12 pt (Large)</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="13" className="text-xs">13 pt (X-Large)</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 text-xs">
              <RulerIcon className="size-3.5 text-muted-foreground shrink-0" />
              <span>Line Spacing</span>
              <span className="ml-auto text-[11px] text-muted-foreground font-normal">
                {currentLineSpacing} em
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-44">
              <DropdownMenuRadioGroup
                value={String(currentLineSpacing)}
                onValueChange={(val) =>
                  setPublishing((prev) => ({ ...prev, lineSpacing: Number(val) }))
                }
              >
                <DropdownMenuRadioItem value="0.5" className="text-xs">0.5 em (Tight)</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="0.65" className="text-xs">0.65 em (Standard)</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="0.8" className="text-xs">0.8 em (Relaxed)</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="1" className="text-xs">1.0 em (Double)</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        {/* Page Layout Submenus */}
        <DropdownMenuGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 text-xs">
              <BookOpenIcon className="size-3.5 text-muted-foreground shrink-0" />
              <span>Paper Size</span>
              <span className="ml-auto text-[11px] text-muted-foreground font-normal">
                {currentPaperLabel}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-48">
              <DropdownMenuRadioGroup
                value={currentPaper}
                onValueChange={(val) =>
                  setPublishing((prev) => ({ ...prev, paperSize: val as any }))
                }
              >
                {PAPER_SIZES.map((paper) => (
                  <DropdownMenuRadioItem key={paper.id} value={paper.id} className="text-xs">
                    <span>{paper.label}</span>
                    <span className="ml-auto text-[10px] text-muted-foreground">{paper.desc}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 text-xs">
              <RulerIcon className="size-3.5 text-muted-foreground shrink-0" />
              <span>Margins</span>
              <span className="ml-auto text-[11px] text-muted-foreground font-normal">
                {currentMarginLabel}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-44">
              <DropdownMenuRadioGroup
                value={currentMargin}
                onValueChange={(val) =>
                  setPublishing((prev) => ({ ...prev, margin: val as any }))
                }
              >
                {MARGIN_OPTIONS.map((m) => (
                  <DropdownMenuRadioItem key={m.id} value={m.id} className="text-xs">
                    <span>{m.label}</span>
                    <span className="ml-auto text-[10px] text-muted-foreground">{m.desc}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 text-xs">
              <PaletteIcon className="size-3.5 text-muted-foreground shrink-0" />
              <span>Accent Color</span>
              <span className="ml-auto flex items-center gap-1.5">
                <span className={cn('size-2.5 rounded-full', currentAccentObj?.color ?? 'bg-blue-600')} />
                <span className="text-[11px] text-muted-foreground font-normal">
                  {currentAccentObj?.name ?? 'Blue'}
                </span>
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-40">
              <DropdownMenuRadioGroup
                value={currentAccent}
                onValueChange={(val) =>
                  setPublishing((prev) => ({ ...prev, accentColor: val }))
                }
              >
                {ACCENT_COLORS.map((c) => (
                  <DropdownMenuRadioItem key={c.id} value={c.id} className="text-xs gap-2">
                    <span className={cn('size-3 rounded-full shrink-0', c.color)} />
                    <span>{c.name}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        {/* Toggles */}
        <DropdownMenuGroup>
          <DropdownMenuCheckboxItem
            checked={pageNumbers}
            onCheckedChange={(checked) =>
              setPublishing((prev) => ({ ...prev, pageNumbers: checked }))
            }
            className="text-xs"
          >
            Page Numbers
          </DropdownMenuCheckboxItem>

          <DropdownMenuCheckboxItem
            checked={header}
            onCheckedChange={(checked) =>
              setPublishing((prev) => ({ ...prev, header: checked }))
            }
            className="text-xs"
          >
            Running Header
          </DropdownMenuCheckboxItem>

          <DropdownMenuCheckboxItem
            checked={footer}
            onCheckedChange={(checked) =>
              setPublishing((prev) => ({ ...prev, footer: checked }))
            }
            className="text-xs"
          >
            Document Footer
          </DropdownMenuCheckboxItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Backward-compatible alias for existing imports
export const DocumentSettingsSheet = DocumentSettingsMenu;
export type DocumentSettingsSheetProps = DocumentSettingsMenuProps;
