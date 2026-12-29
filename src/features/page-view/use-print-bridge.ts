import { useEffect, useRef, type RefObject } from 'react';
import type { useUnderleafEditor } from '@/editor/create-editor';
import type { sheetGeometry } from './sheet-css';
import { PRINT_MODE } from '@/lib/print-mode';

interface PrintState {
  pageCount: number;
  geometry: ReturnType<typeof sheetGeometry>;
  hasCover: boolean;
  chapterBreaks: boolean;
  editor: ReturnType<typeof useUnderleafEditor>;
}

export function usePrintBridge(sheetRef: RefObject<HTMLDivElement | null>, state: PrintState) {
  const printState = useRef(state);
  printState.current = state;
  useEffect(() => {
    if (!PRINT_MODE) return;
    const host = window as Window & { underleafPrintReady?: (quality: boolean) => Promise<unknown> };
    host.underleafPrintReady = async (quality) =>
      (await import('@/lib/print-ready')).whenPrintReady(() => sheetRef.current, () => {
        const { pageCount, geometry, hasCover, chapterBreaks, editor } = printState.current;
        const { widthPx, heightPx, marginPx } = geometry;
        return { pageCount, widthPx, heightPx, marginPx, hasCover, chapterBreaks, content: quality ? editor.children : undefined };
      });
    return () => { delete host.underleafPrintReady; };
  }, [sheetRef]);
}
