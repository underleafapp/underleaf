import { Analytics } from '@/lib/analytics';

import { useTourStore } from './tour-store';

/** The tour's practice document, made fresh each time it starts from the home screen. */
export const TOUR_DOCUMENT_TITLE = 'My first document';

/** Starts the tour; the caller then opens the practice document. */
export function beginTour(): void {
  Analytics.tourStarted();
  useTourStore.getState().start();
}
