import { useEffect, useState } from 'react';
import { applyStyleValues, styleValuesOf } from '@underleaf/document-core/style';
import { DEFAULT_THEME_ID, newDocumentPublishing } from '@underleaf/document-core/theme';
import equal from 'fast-deep-equal';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { PanelRow, PanelSection, Stepper } from '@/components/ui/inspector';
import { Segmented } from '@/components/ui/segmented';
import { FONT_SIZES, FontSelect, withChange, type LookChange } from '@/features/page-settings/look-controls';
import { PaperSelect } from '@/features/page-settings/paper-select';
import { usePageViewMode } from '@/features/page-view/view-mode-store';
import { desktopApp } from '@/lib/desktop-app';
import { errorText } from '@/lib/error-text';

type Publishing = Record<string, unknown>;

/** Settings > Documents: what a new blank document starts with, and the view documents open in. */
export function NewDocumentSettings() {
  const library = desktopApp()?.library;
  const [publishing, setPublishing] = useState<Publishing | null>(null);
  const mode = usePageViewMode((state) => state.mode);
  const setMode = usePageViewMode((state) => state.setMode);
  useEffect(() => {
    let current = true;
    const read = () => { library?.defaults?.().then((kept) => { if (current) setPublishing(kept.publishing); }, () => undefined); };
    read();
    // "Use as Default" in a document's window changes them too.
    window.addEventListener('focus', read);
    return () => { current = false; window.removeEventListener('focus', read); };
  }, [library]);
  if (!publishing) return null;

  const { tokens, layout } = styleValuesOf(publishing);
  const save = (next: Publishing) => {
    setPublishing(next);
    library?.setDefaults?.(next).then((kept) => setPublishing(kept.publishing), (error: unknown) => {
      setPublishing(publishing);
      toast.error(errorText(error));
    });
  };
  const change = (look: LookChange) => save(applyStyleValues(publishing, withChange(styleValuesOf(publishing), look), null));
  return (
    <>
      <PanelSection title="New documents">
        <PanelRow label="Font">
          <FontSelect kind="bodyFont" value={tokens.bodyFont} onChange={(font) => change({ tokens: { bodyFont: font as typeof tokens.bodyFont, headingFont: font as typeof tokens.headingFont } })} />
        </PanelRow>
        <PanelRow label="Size">
          <Stepper label="Font size" value={layout.fontSize} steps={FONT_SIZES} format={(value) => `${value} pt`} onChange={(fontSize) => change({ layout: { fontSize } })} />
        </PanelRow>
        <PanelRow label="Paper">
          <PaperSelect value={publishing.paperSize as string | undefined} onChange={(paperSize) => save({ ...publishing, paperSize })} />
        </PanelRow>
        <p className="pt-1 text-xs text-muted-foreground">To start from a look you already have, open that document and choose Use as Default for New Documents at the end of its Format tab.</p>
        {!equal(publishing, newDocumentPublishing()) ? (
          <div className="flex justify-end pb-1"><Button size="sm" variant="outline" onClick={() => save({})}>Reset</Button></div>
        ) : null}
      </PanelSection>
      <PanelSection title="View">
        <PanelRow label="Open in">
          <Segmented label="Open in" className="w-44" value={mode} onChange={setMode} options={[{ value: 'continuous', label: 'Continuous' }, { value: 'pages', label: 'Pages' }]} />
        </PanelRow>
      </PanelSection>
    </>
  );
}

/** The end of the Format tab: new documents look like this one. */
export function UseAsDefault({ publishing }: { publishing: Publishing }) {
  const setDefaults = desktopApp()?.library?.setDefaults;
  if (!setDefaults) return null;
  return (
    <div className="mx-3 my-3">
      <Button
        size="sm"
        variant="outline"
        className="w-full"
        onClick={() => { setDefaults({ theme: DEFAULT_THEME_ID, ...publishing }).then(() => toast.success('New documents will look like this one'), (error: unknown) => toast.error(errorText(error))); }}
      >
        Use as Default for New Documents
      </Button>
    </div>
  );
}
