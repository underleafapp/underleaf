import { useState } from 'react';
import { create } from 'zustand';
import { CheckIcon, CopyIcon } from '@phosphor-icons/react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Segmented } from '@/components/ui/segmented';
import { AGENT_INSTALL_PROMPT, INSTALL_COMMANDS } from '@/lib/install-commands';
import { trackEvent } from '@/lib/analytics';

const useDownloadDialogStore = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

/** Open the download dialog from anywhere in the browser editor. */
export function openDownloadDialog(from: string): void {
  trackEvent('browser_download_clicked', { from });
  useDownloadDialogStore.getState().setOpen(true);
}

type Platform = (typeof INSTALL_COMMANDS)[number]['label'];

function platformOfThisComputer(): Platform {
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  return /windows/i.test(agent) ? 'Windows' : 'macOS / Linux';
}

function useCopied(): [string | null, (key: string, text: string) => void] {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(key);
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1800);
    }, () => undefined);
  };
  return [copied, copy];
}

/** How to get the app: hand a prompt to your agent, or run the install yourself. */
export function DownloadDialog() {
  const open = useDownloadDialogStore((state) => state.open);
  const setOpen = useDownloadDialogStore((state) => state.setOpen);
  const [platform, setPlatform] = useState<Platform>(platformOfThisComputer);
  const [copied, copy] = useCopied();
  const install = INSTALL_COMMANDS.find((item) => item.label === platform) ?? INSTALL_COMMANDS[0];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] gap-5 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-title text-xl font-normal">Get Underleaf</DialogTitle>
          <DialogDescription>Free, and your documents stay on your computer. Write with Claude Code or Codex right on the page.</DialogDescription>
        </DialogHeader>

        <section className="flex min-w-0 flex-col gap-2">
          <h4 className="text-xs font-medium text-foreground">Let your agent set it up</h4>
          <p className="text-ui text-muted-foreground">Paste this into Claude Code or Codex. It installs Underleaf and connects itself.</p>
          <Button onClick={() => { trackEvent('browser_install_prompt_copied'); copy('prompt', AGENT_INSTALL_PROMPT); }} className="self-start">
            {copied === 'prompt' ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
            {copied === 'prompt' ? 'Copied' : 'Copy prompt for your agent'}
          </Button>
        </section>

        <section className="flex min-w-0 flex-col gap-2 border-t border-line pt-4">
          <h4 className="text-xs font-medium text-foreground">Or install it yourself</h4>
          <Segmented
            label="Platform"
            value={platform}
            options={INSTALL_COMMANDS.map((item) => ({ value: item.label, label: item.label }))}
            onChange={setPlatform}
          />
          <div className="flex min-w-0 items-center gap-1 rounded-md bg-secondary py-1 pr-1 pl-2.5">
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs text-foreground [scrollbar-width:none]">{install.command}</code>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Copy the ${install.label} command`}
              title="Copy"
              onClick={() => { trackEvent('browser_install_command_copied', { platform: install.label }); copy('command', install.command); }}
            >
              {copied === 'command' ? <CheckIcon /> : <CopyIcon />}
            </Button>
          </div>
          <p className="text-2xs text-ink-faint">Then run <code className="font-mono">underleaf</code> to open your documents.</p>
        </section>
      </DialogContent>
    </Dialog>
  );
}
