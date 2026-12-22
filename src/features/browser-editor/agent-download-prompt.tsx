import { useState } from 'react';
import { ArrowRightIcon, CheckIcon, CopyIcon } from '@underleaf/document-export/product-icons';

import { Button } from '@/components/ui/button';
import { AGENT_INSTALL_PROMPT } from '@/lib/install-commands';
import { openDownloadDialog } from './download-dialog';
import { trackEvent } from '@/lib/analytics';

/**
 * The Chipi tab in the browser editor: the agent works on the person's own
 * computer, so this points them to the app, or hands them a prompt their
 * agent can install it from.
 */
export function AgentDownloadPrompt() {
  const [copied, setCopied] = useState(false);
  const copyPrompt = () => {
    trackEvent('browser_download_clicked', { from: 'agent_prompt' });
    void navigator.clipboard?.writeText(AGENT_INSTALL_PROMPT).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }, () => undefined);
  };
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 px-6 py-8 text-center">
      <div className="flex flex-col gap-1.5">
        <h3 className="font-title text-lg leading-snug text-foreground">Your agent lives in the app</h3>
        <p className="mx-auto max-w-72 text-ui leading-relaxed text-muted-foreground">
          Claude or Codex, editing right on the page.
        </p>
      </div>
      <div className="flex flex-col items-stretch gap-2">
        <Button size="sm" onClick={() => openDownloadDialog('agent')}>
          Download Underleaf
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
        <Button variant="outline" size="sm" onClick={copyPrompt}>
          {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
          {copied ? 'Copied, paste it into your agent' : 'Copy prompt for your agent'}
        </Button>
      </div>
    </div>
  );
}
