import { useEffect, useState, useSyncExternalStore } from 'react';
import { SpinnerGapIcon } from '@underleaf/document-export/product-icons';

import { HEADER_PX } from '@/components/progressive-fade';
import { servedConnection, type ServedConnection } from '@/lib/served-app';

/** A hand-over between two Underleaf processes takes a moment: no notice for gaps shorter than this. */
const SHOW_AFTER_MS = 1500;

const CONNECTED: ServedConnection = { state: 'connected', since: 0 };
const noStore = () => () => undefined;

/**
 * Says so under the header while a page served by `underleaf open` has lost its server (the agent's session
 * ended, or it is restarting). Nothing is lost meanwhile: the page keeps the edits and saves them once a
 * server is back at the same address (`served-app.ts`).
 */
export function ServedConnectionNotice() {
  const store = servedConnection();
  const connection = useSyncExternalStore(store?.subscribe ?? noStore, () => store?.get() ?? CONNECTED);
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (connection.state === 'connected') return;
    const id = setTimeout(() => setLate(true), Math.max(0, connection.since + SHOW_AFTER_MS - Date.now()));
    return () => clearTimeout(id);
  }, [connection.state, connection.since]);
  if (connection.state === 'connected' || !late) return null;
  const missing = connection.state === 'missing';
  return (
    <div
      role="status"
      data-underleaf-ui
      className="pointer-events-auto absolute left-1/2 z-50 flex max-w-[min(30rem,calc(100%-2rem))] -translate-x-1/2 items-start gap-2.5 surface-floating rounded-lg px-3 py-2 text-ui print:hidden"
      style={{ top: HEADER_PX + 8 }}
    >
      <SpinnerGapIcon className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" />
      <div className="min-w-0">
        <p className="font-medium">{missing ? 'This document isn’t open in Underleaf right now' : 'Reconnecting to Underleaf…'}</p>
        <p className="text-muted-foreground text-xs leading-relaxed">
          {missing
            ? 'Ask your agent to open it again. This page picks up where it is, with your edits.'
            : 'Your edits stay on this page and are saved as soon as it’s back. If your agent’s session ended, ask it to open the document again.'}
        </p>
      </div>
    </div>
  );
}
