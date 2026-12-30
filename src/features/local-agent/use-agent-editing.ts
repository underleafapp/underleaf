import * as React from 'react';
import deepEqual from 'fast-deep-equal';
import { useLocalAgentStore } from './local-agent-store';

/** How long a block keeps its calm "being written" look after its last change while the agent works. */
const SETTLE_MS = 900;
/** After the run ends, one last short beat so the finished render swaps in smoothly. */
const FINISH_MS = 350;

/**
 * True while the Agent is writing to a block: its content changed during a run and has not been
 * quiet for a moment. A diagram, chart or drawing shows a progress animation and keeps its last
 * good picture instead of rendering a half-written state. Slate replaces changed elements, so
 * only compare their contents when a run is active and the reference has changed.
 */
export function useAgentEditing(element: object, readOnly = false): boolean {
  const running = useLocalAgentStore((state) => state.running);
  const [editing, setEditing] = React.useState(false);
  const previous = React.useRef(element);
  const timer = React.useRef<number | undefined>(undefined);

  const settleIn = React.useCallback((ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setEditing(false), ms);
  }, []);

  React.useEffect(() => {
    const before = previous.current;
    previous.current = element;
    if (readOnly) {
      window.clearTimeout(timer.current);
      setEditing(false);
      return;
    }
    if (!running || deepEqual(before, element)) return;
    setEditing(true);
    settleIn(SETTLE_MS);
  }, [element, running, readOnly, settleIn]);

  React.useEffect(() => {
    if (!running && editing && !readOnly) settleIn(FINISH_MS);
  }, [running, editing, readOnly, settleIn]);

  React.useEffect(() => () => window.clearTimeout(timer.current), []);
  return !readOnly && editing;
}
