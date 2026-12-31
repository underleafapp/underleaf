import { useState } from 'react';
import { ArrowRightIcon, XIcon } from '@underleaf/document-export/product-icons';

import { Button } from '@/components/ui/button';
import { readSessionStorage, writeSessionStorage } from '@/lib/storage';
import { openDownloadDialog } from './download-dialog';

const DISMISSED_KEY = 'underleaf:download-banner-dismissed';

function wasDismissed(): boolean {
  return readSessionStorage(DISMISSED_KEY) === '1';
}

/**
 * A slim bar above the browser editor: this is the web version, and the app
 * brings the agent and keeps documents on the computer. Hidden for the rest
 * of the visit once closed.
 */
export function AppDownloadBanner() {
  const [dismissed, setDismissed] = useState(wasDismissed);
  if (dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    writeSessionStorage(DISMISSED_KEY, '1');
  };
  return (
    <div role="region" aria-label="Get the Underleaf app" className="relative flex shrink-0 items-center justify-center gap-3 border-b border-line bg-background px-10 py-1.5 text-ui print:hidden">
      <p className="min-w-0 truncate text-muted-foreground">
        <span className="text-foreground">You're using the browser version.</span>
        <span className="hidden sm:inline"> The app brings your AI agent.</span>
      </p>
      <Button size="xs" onClick={() => openDownloadDialog('banner')}>
        Download
        <ArrowRightIcon data-icon="inline-end" />
      </Button>
      <Button variant="ghost" size="icon-xs" aria-label="Close" title="Close" onClick={dismiss} className="absolute right-2 text-muted-foreground hover:text-foreground">
        <XIcon />
      </Button>
    </div>
  );
}
