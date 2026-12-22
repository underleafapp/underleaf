import { useEffect, useState } from 'react';

import { useDocumentStore } from '@/editor/document/store';

/** A save shorter than this is not worth mentioning. */
const SLOW_SAVE_MS = 1_200;

/**
 * The state of saving, beside the document's name, only when there is something to know: a save that takes a while, or
 * one that failed, which stays (through the retries) until the file holds the edits.
 */
export function SaveNotice({ onRetry }: { onRetry: () => void }) {
  const status = useDocumentStore((state) => state.saveStatus);
  const reason = useDocumentStore((state) => state.saveError);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (status !== 'saving') return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_SAVE_MS);
    return () => { window.clearTimeout(timer); setSlow(false); };
  }, [status]);

  return (
    <span role="status" className="shrink-0 whitespace-nowrap font-sans text-xs text-muted-foreground empty:hidden">
      {reason !== null ? (
        <span title={reason || undefined}>
          Couldn’t save.{' '}
          <button type="button" onClick={onRetry} className="ui-focus rounded-md text-brand hover:underline [-webkit-app-region:no-drag]">Try Again</button>
        </span>
      ) : slow ? 'Saving…' : null}
    </span>
  );
}
