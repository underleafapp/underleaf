'use client';

import { lazy, Suspense, useState, type ReactElement, type ReactNode } from 'react';
import {
  BookOpenIcon,
  PaletteIcon,
  SlidersHorizontalIcon,
  TextAaIcon,
  TextTIcon,
  RulerIcon,
  UserListIcon,
  FileTextIcon,
  ListNumbersIcon,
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
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { PUBLISHING_TEMPLATES } from '@underleaf/document-core/publishing-templates';
import { FONT_CATALOG, resolveFontFamily, fontIdForStoredValue, DEFAULT_FONT_FAMILY } from '@/lib/fonts';
import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';

const FrontMatterDialog = lazy(() => import('@/features/front-matter/front-matter-dialog').then((module) => ({ default: module.FrontMatterDialog })));

export interface DocumentSettingsMenuProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactElement;
  extraItems?: ReactNode;
}

const PAPER_SIZES = [
  { id: 'a4', label: 'A4', desc: '210 × 297 mm' },
  { id: 'us-letter', label: 'US Letter', desc: '8.5 × 11 in' },
  { id: 'legal', label: 'Legal', desc: '8.5 × 14 in' },
  { id: 'a3', label: 'A3', desc: '297 × 420 mm' },
  { id: 'a5', label: 'A5', desc: '148 × 210 mm' },
  { id: 'b5', label: 'B5', desc: '176 × 250 mm' },
] as const;

const MARGIN_OPTIONS = [
  { id: 'compact', label: 'Compact', desc: '1.5 cm' },
  { id: 'normal', label: 'Normal', desc: '2.5 cm' },
  { id: 'wide', label: 'Wide', desc: '3.5 cm' },
] as const;

const HEADING_NUMBERING_OPTIONS = [
  { id: 'off', label: 'Off', example: 'Introduction' },
  { id: '1', label: '1, 2, 3', example: '1  2  3' },
  { id: '1.1', label: '1.1', example: '1  1.1' },
  { id: '1.1.1', label: '1.1.1', example: '1  1.1  1.1.1' },
  { id: 'I', label: 'I, II, III', example: 'I  II' },
  { id: 'I.1', label: 'I.1', example: 'I  I.1' },
  { id: 'a', label: 'a, b, c', example: 'a  b' },
  { id: 'a.1', label: 'a.1', example: 'a  a.1' },
] as const;

const ACCENT_COLORS = [
  { id: '#1d4ed8', name: 'Blue', color: 'bg-blue-600' },
  { id: '#4f46e5', name: 'Indigo', color: 'bg-indigo-600' },
  { id: '#7c3aed', name: 'Violet', color: 'bg-violet-600' },
  { id: '#059669', name: 'Emerald', color: 'bg-emerald-600' },
  { id: '#e11d48', name: 'Rose', color: 'bg-rose-600' },
  { id: '#d97706', name: 'Amber', color: 'bg-amber-600' },
  { id: '#0f172a', name: 'Slate', color: 'bg-slate-900' },
] as const;

export function DocumentSettingsMenu({
  open,
  onOpenChange,
  children,
  extraItems,
}: DocumentSettingsMenuProps) {
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing);
  const [frontMatterOpen, setFrontMatterOpen] = useState(false);
  const currentTemplate = PUBLISHING_TEMPLATES.find((template) => Object.entries(template.publishing).every(([key, value]) => key === 'headingNumbering' || publishing[key] === value));
  const hasFrontMatter = Boolean(publishing.frontMatter);

  const currentFont = resolveFontFamily(publishing.fontFamily) ?? DEFAULT_FONT_FAMILY;
  const currentFontId = fontIdForStoredValue(currentFont) ?? "default";
  const currentPaper = publishing.paperSize || 'a4';
  const currentMargin = publishing.margin || 'normal';
  const currentFontSize = publishing.fontSize || 11;
  const currentLineSpacing = publishing.lineSpacing || 0.65;
  const currentAccent = publishing.accentColor || '#1d4ed8';
  const currentHeadingNumbering = publishing.headingNumbering ?? 'off';
  const currentHeadingNumberingLabel = HEADING_NUMBERING_OPTIONS.find((option) => option.id === currentHeadingNumbering)?.label ?? 'Off';
  const pageNumbers = publishing.pageNumbers !== false;
  const header = publishing.header === true;
  const footer = publishing.footer !== false;

  const currentPaperLabel = PAPER_SIZES.find((p) => p.id === currentPaper)?.label ?? currentPaper;
  const currentMarginLabel = MARGIN_OPTIONS.find((m) => m.id === currentMargin)?.label ?? currentMargin;
  const currentAccentObj = ACCENT_COLORS.find((c) => c.id === currentAccent);

  return (
    <>
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      {children ? (
        <DropdownMenuTrigger render={children} />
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
        <div className="px-2 py-1.5">
          <p className="text-xs font-semibold">Document &amp; PDF Settings</p>
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
            Configure typography, page layout, and Typst compiler options.
          </p>
        </div>
        <DropdownMenuSeparator />
        {extraItems}
        {extraItems && <DropdownMenuSeparator />}
        <DropdownMenuGroup>
          <DropdownMenuItem className="gap-2 text-xs" onClick={() => setFrontMatterOpen(true)}>
            <UserListIcon className="size-3.5 text-muted-foreground shrink-0" />
            <span>Front matter…</span>
            <span className="ml-auto text-[11px] text-muted-foreground font-normal">{hasFrontMatter ? 'Set' : 'None'}</span>
          </DropdownMenuItem>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 text-xs">
              <FileTextIcon className="size-3.5 text-muted-foreground shrink-0" />
              <span>Template</span>
              <span className="ml-auto text-[11px] text-muted-foreground font-normal">
                {currentTemplate?.label ?? 'Custom'}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-64">
              <DropdownMenuRadioGroup
                value={currentTemplate?.id ?? ''}
                onValueChange={(val) => {
                  const selected = PUBLISHING_TEMPLATES.find((template) => template.id === val);
                  if (selected) {
                    setPublishing((prev) => {
                      // A null value removes the setting (article drops the numbering conference added).
                      const next: Record<string, unknown> = { ...prev, ...selected.publishing };
                      for (const [key, value] of Object.entries(next)) if (value === null) delete next[key];
                      return next as typeof prev;
                    });
                  }
                }}
              >
                {PUBLISHING_TEMPLATES.map((template) => (
                  <DropdownMenuRadioItem key={template.id} value={template.id} className="text-xs">
                    <span>{template.label}</span>
                    <span className="ml-auto text-[10px] text-muted-foreground">{template.publishing.columns === 2 ? '2 columns' : `${template.publishing.fontSize} pt`}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuGroup>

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
                value={currentFontId}
                onValueChange={(val) => {
                  if (val === 'default') setPublishing((prev) => ({ ...prev, fontFamily: undefined }));
                  else if (FONT_CATALOG.some((font) => font.id === val))
                    setPublishing((prev) => ({ ...prev, fontFamily: val }));
                }}
              >
                <DropdownMenuRadioItem value="default" className="text-xs">{DEFAULT_FONT_FAMILY} (Default)</DropdownMenuRadioItem>
                {FONT_CATALOG.map((font) => (
                  <DropdownMenuRadioItem key={font.id} value={font.id} className="text-xs">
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
                onValueChange={(val) => {
                  const selected = [9, 10, 11, 12, 13].find((size) => String(size) === val);
                  if (selected !== undefined) setPublishing((prev) => ({ ...prev, fontSize: selected }));
                }}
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
                onValueChange={(val) => {
                  const selected = [0.5, 0.65, 0.8, 1].find((spacing) => String(spacing) === val);
                  if (selected !== undefined) setPublishing((prev) => ({ ...prev, lineSpacing: selected }));
                }}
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
                onValueChange={(val) => {
                  const selected = PAPER_SIZES.find((paper) => paper.id === val);
                  if (selected) setPublishing((prev) => ({ ...prev, paperSize: selected.id }));
                }}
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
                onValueChange={(val) => {
                  const selected = MARGIN_OPTIONS.find((margin) => margin.id === val);
                  if (selected) setPublishing((prev) => ({ ...prev, margin: selected.id }));
                }}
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
              <ListNumbersIcon className="size-3.5 text-muted-foreground shrink-0" />
              <span>Heading Numbers</span>
              <span className="ml-auto text-[11px] text-muted-foreground font-normal">
                {currentHeadingNumberingLabel}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-48">
              <DropdownMenuRadioGroup
                value={currentHeadingNumbering}
                onValueChange={(val) => {
                  const selected = HEADING_NUMBERING_OPTIONS.find((option) => option.id === val);
                  if (!selected) return;
                  setPublishing((prev) => {
                    const { headingNumbering: _previous, ...rest } = prev;
                    return selected.id === 'off' ? rest : { ...rest, headingNumbering: selected.id };
                  });
                }}
              >
                {HEADING_NUMBERING_OPTIONS.map((option) => (
                  <DropdownMenuRadioItem key={option.id} value={option.id} className="text-xs">
                    <span>{option.label}</span>
                    <span className="ml-auto text-[10px] text-muted-foreground">{option.example}</span>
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
                onValueChange={(val) => {
                  const selected = ACCENT_COLORS.find((color) => color.id === val);
                  if (selected) setPublishing((prev) => ({ ...prev, accentColor: selected.id }));
                }}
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
    {frontMatterOpen && (
      <Suspense fallback={null}>
        <FrontMatterDialog open={frontMatterOpen} onOpenChange={setFrontMatterOpen} />
      </Suspense>
    )}
    </>
  );
}
