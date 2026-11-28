import { ArrowRightIcon } from '@phosphor-icons/react';

import { Button } from '@/components/ui/button';
import { INSTALL_PAGE_HREF } from '@/lib/install-commands';
import { trackEvent } from '@/lib/analytics';

/**
 * The Agent tab in the browser editor: the agent works on the person's own
 * computer, so this points them to the app.
 */
export function AgentDownloadPrompt() {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 px-6 py-8 text-center">
      <div className="flex flex-col gap-1.5">
        <h3 className="font-title text-lg leading-snug text-foreground">Your agent lives in the app</h3>
        <p className="mx-auto max-w-72 text-ui leading-relaxed text-muted-foreground">
          Claude Code or Codex, editing right on the page.
        </p>
      </div>
      <Button
        size="sm"
        render={<a href={INSTALL_PAGE_HREF} />}
        nativeButton={false}
        onClick={() => trackEvent('browser_download_clicked', { from: 'agent' })}
      >
        Download Underleaf
        <ArrowRightIcon data-icon="inline-end" />
      </Button>
    </div>
  );
}
