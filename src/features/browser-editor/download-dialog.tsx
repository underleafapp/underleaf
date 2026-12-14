import { create } from 'zustand';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { InstallPrompt } from '@/components/landing/install-prompt';
import { trackEvent } from '@/lib/analytics';

const useDownloadDialogStore = create<{ open: boolean; from: string; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  from: '',
  setOpen: (open) => set({ open }),
}));

/** Open the download dialog from anywhere in the browser editor. */
export function openDownloadDialog(from: string): void {
  trackEvent('browser_download_clicked', { from });
  useDownloadDialogStore.setState({ open: true, from });
}

/** How to get the desktop app: the same downloads and install steps as the website. */
export function DownloadDialog() {
  const open = useDownloadDialogStore((state) => state.open);
  const setOpen = useDownloadDialogStore((state) => state.setOpen);
  const exporting = useDownloadDialogStore((state) => state.from === 'export');
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] gap-5 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-title text-xl font-normal">{exporting ? 'Export from the app' : 'Get Underleaf'}</DialogTitle>
          <DialogDescription>
            {exporting
              ? 'PDFs come from the Underleaf app, free for Mac, Windows and Linux. Your agent can write the document with you there too.'
              : 'Free, and your documents stay on your computer. Write with Claude or Codex right on the page.'}
          </DialogDescription>
        </DialogHeader>
        <InstallPrompt />
      </DialogContent>
    </Dialog>
  );
}
