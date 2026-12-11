import { create } from 'zustand';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { InstallPrompt } from '@/components/landing/install-prompt';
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

/** How to get the desktop app: the same downloads and install steps as the website. */
export function DownloadDialog() {
  const open = useDownloadDialogStore((state) => state.open);
  const setOpen = useDownloadDialogStore((state) => state.setOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] gap-5 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-title text-xl font-normal">Get Underleaf</DialogTitle>
          <DialogDescription>Free, and your documents stay on your computer. Write with Claude or Codex right on the page.</DialogDescription>
        </DialogHeader>
        <InstallPrompt />
      </DialogContent>
    </Dialog>
  );
}
