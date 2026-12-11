import { motion } from 'motion/react';
import { SpinnerGapIcon } from '@phosphor-icons/react';

import { Button } from '@/components/ui/button';
import { Analytics } from '@/lib/analytics';

import { Chipi } from '@/features/chipi/chipi';
import { useTourStore } from './tour-store';

/** The tour's practice document, made fresh each time it starts from the home screen. */
export const TOUR_DOCUMENT_TITLE = 'My first document';

/**
 * The home screen's hello on first launch: Chipi offers the tour, which opens a
 * fresh practice document and carries on in the editor.
 */
export function HomeWelcome({ busy, onStart }: { busy: boolean; onStart: () => void }) {
  const status = useTourStore((state) => state.status);
  if (status !== 'unseen') return null;
  return (
    <motion.section
      aria-label="Welcome"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="surface-panel mb-8 flex flex-col gap-4 p-5 sm:flex-row sm:items-center"
    >
      <div className="relative grid shrink-0 place-items-center">
        <span aria-hidden="true" className="chipi-glow absolute size-28" />
        <Chipi size={52} mood="wave" entrance="pop" ground label="Chipi, waving" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-title text-lg">Welcome to Underleaf! I’m Chipi.</p>
        <p className="mt-1 max-w-xl text-ui text-muted-foreground">
          Let's make your first document together. You'll learn by doing: a few tiny quests, about three minutes, with a little confetti for every win.
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button variant="ghost" onClick={() => { Analytics.tourSkipped(); useTourStore.getState().dismiss(); }}>Maybe later</Button>
        <Button variant="brand" onClick={onStart} disabled={busy}>
          {busy ? <SpinnerGapIcon className="size-4 animate-spin" /> : null}
          Start the tour
        </Button>
      </div>
    </motion.section>
  );
}

/** Starts the tour; the caller then opens the practice document. */
export function beginTour(): void {
  Analytics.tourStarted();
  useTourStore.getState().start();
}
