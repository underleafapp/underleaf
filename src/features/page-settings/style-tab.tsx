import { useEffect } from 'react';

import { StyleCard } from '@/features/styles/style-card';
import { StyleControls } from '@/features/styles/style-controls';
import { useStyleLibrary } from '@/features/styles/style-library';
import { useDocumentStyle } from '@/features/styles/use-document-style';
import { PageSection } from './page-section';

/**
 * How the document looks, in two parts: its style (which one, then the
 * typeface, size, spacing and color people adjust) and the page it is set on.
 */
export function StyleTab() {
  const documentStyle = useDocumentStyle();
  const load = useStyleLibrary((s) => s.load);
  const status = useStyleLibrary((s) => s.status);
  useEffect(() => { if (status === 'idle') void load(); }, [load, status]);

  return (
    <>
      <StyleCard documentStyle={documentStyle} />
      <StyleControls tokens={documentStyle.values.tokens} layout={documentStyle.values.layout} onChange={documentStyle.change} />
      <PageSection />
    </>
  );
}
