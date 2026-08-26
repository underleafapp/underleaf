'use client';

import {
  BookOpenIcon,
  CheckIcon,
  PaletteIcon,
  SlidersHorizontalIcon,
  TextAaIcon,
} from '@phosphor-icons/react';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { FONT_CATALOG, resolveFontFamily, DEFAULT_FONT_FAMILY } from '@/lib/fonts';
import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';

export interface DocumentSettingsSheetProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const PAPER_SIZES = [
  { id: 'a4', label: 'A4 (210 × 297 mm)' },
  { id: 'us-letter', label: 'US Letter (8.5 × 11 in)' },
  { id: 'legal', label: 'Legal (8.5 × 14 in)' },
  { id: 'a5', label: 'A5 (148 × 210 mm)' },
  { id: 'b5', label: 'B5 (176 × 250 mm)' },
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

export function DocumentSettingsSheet({
  open,
  onOpenChange,
}: DocumentSettingsSheetProps) {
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

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto p-6">
        <SheetHeader className="pb-4 border-b border-border/60">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <SlidersHorizontalIcon className="size-4" />
            </div>
            <div>
              <SheetTitle className="text-base font-semibold">Document & PDF Settings</SheetTitle>
              <SheetDescription className="text-xs text-muted-foreground">
                Configure typography, page layout, and Typst compiler options.
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="py-6 space-y-6">
          {/* Typography */}
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground uppercase tracking-wider">
              <TextAaIcon className="size-4 text-primary" />
              <span>Typography</span>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Font Family</Label>
              <select
                value={currentFont}
                onChange={(e) =>
                  setPublishing((prev) => ({ ...prev, fontFamily: e.target.value }))
                }
                className="w-full h-9 rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {FONT_CATALOG.map((font) => (
                  <option key={font.id} value={font.family}>
                    {font.family} ({font.category})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Base Font Size</Label>
                <select
                  value={currentFontSize}
                  onChange={(e) =>
                    setPublishing((prev) => ({
                      ...prev,
                      fontSize: Number(e.target.value),
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value={9}>9 pt (Compact)</option>
                  <option value={10}>10 pt (Small)</option>
                  <option value={11}>11 pt (Standard)</option>
                  <option value={12}>12 pt (Large)</option>
                  <option value={13}>13 pt (X-Large)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Line Spacing</Label>
                <select
                  value={currentLineSpacing}
                  onChange={(e) =>
                    setPublishing((prev) => ({
                      ...prev,
                      lineSpacing: Number(e.target.value),
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value={0.5}>0.5 em (Tight)</option>
                  <option value={0.65}>0.65 em (Standard)</option>
                  <option value={0.8}>0.8 em (Relaxed)</option>
                  <option value={1.0}>1.0 em (Double)</option>
                </select>
              </div>
            </div>
          </div>

          <div className="h-px bg-border/60" />

          {/* Page Layout */}
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground uppercase tracking-wider">
              <BookOpenIcon className="size-4 text-primary" />
              <span>Page Layout</span>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Paper Size</Label>
              <div className="grid grid-cols-2 gap-2">
                {PAPER_SIZES.map((paper) => (
                  <button
                    key={paper.id}
                    type="button"
                    onClick={() =>
                      setPublishing((prev) => ({ ...prev, paperSize: paper.id as any }))
                    }
                    className={cn(
                      'flex flex-col items-start p-2.5 rounded-lg border text-left text-xs transition-all',
                      currentPaper === paper.id
                        ? 'border-primary bg-primary/5 text-foreground font-medium shadow-xs'
                        : 'border-border hover:bg-accent text-muted-foreground'
                    )}
                  >
                    <span>{paper.label.split(' ')[0]}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {paper.label.replace(/^.*?\(|\)/g, '')}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Margins</Label>
              <div className="grid grid-cols-3 gap-2">
                {MARGIN_OPTIONS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      setPublishing((prev) => ({ ...prev, margin: m.id as any }))
                    }
                    className={cn(
                      'flex flex-col items-center py-2 px-1 rounded-lg border text-center text-xs transition-all',
                      currentMargin === m.id
                        ? 'border-primary bg-primary/5 text-foreground font-medium shadow-xs'
                        : 'border-border hover:bg-accent text-muted-foreground'
                    )}
                  >
                    <span>{m.label}</span>
                    <span className="text-[10px] text-muted-foreground">{m.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="h-px bg-border/60" />

          {/* Accent Color */}
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground uppercase tracking-wider">
              <PaletteIcon className="size-4 text-primary" />
              <span>Accent Color</span>
            </div>

            <div className="flex flex-wrap gap-2.5">
              {ACCENT_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() =>
                    setPublishing((prev) => ({ ...prev, accentColor: c.id }))
                  }
                  className={cn(
                    'relative size-7 rounded-full flex items-center justify-center transition-transform hover:scale-110 focus:outline-none',
                    c.color,
                    currentAccent === c.id ? 'ring-2 ring-primary ring-offset-2' : ''
                  )}
                  title={c.name}
                >
                  {currentAccent === c.id && (
                    <CheckIcon className="size-3.5 text-white stroke-[2.5]" />
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className="h-px bg-border/60" />

          {/* Headers, Footers & Numbers */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-xs font-medium text-foreground">Page Numbers</Label>
                <p className="text-[11px] text-muted-foreground">
                  Display centered page numbering in footer
                </p>
              </div>
              <Switch
                checked={pageNumbers}
                onCheckedChange={(checked) =>
                  setPublishing((prev) => ({ ...prev, pageNumbers: checked }))
                }
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-xs font-medium text-foreground">Running Header</Label>
                <p className="text-[11px] text-muted-foreground">
                  Show document title at the top of each page
                </p>
              </div>
              <Switch
                checked={header}
                onCheckedChange={(checked) =>
                  setPublishing((prev) => ({ ...prev, header: checked }))
                }
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-xs font-medium text-foreground">Footer</Label>
                <p className="text-[11px] text-muted-foreground">
                  Include document footer section
                </p>
              </div>
              <Switch
                checked={footer}
                onCheckedChange={(checked) =>
                  setPublishing((prev) => ({ ...prev, footer: checked }))
                }
              />
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
