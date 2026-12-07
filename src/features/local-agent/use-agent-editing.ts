import * as React from 'react';
import { useLocalAgentStore } from './local-agent-store';

/** How long a block keeps its calm "being written" look after its last change while the agent works. */
const SETTLE_MS = 900;
/** After the run ends, one last short beat so the finished render swaps in smoothly. */
const FINISH_MS = 350;

/**
 * True while the Agent is writing to a block: its content changed during a run and has not been
 * quiet for a moment. A diagram, chart or drawing shows a progress animation and keeps its last
 * good picture instead of rendering a half-written state. `signature` is any string that changes
 * whenever the block's content does.
 */
export function useAgentEditing(signature: string): boolean {
  const running = useLocalAgentStore((state) => state.running);
  const [editing, setEditing] = React.useState(false);
  const previous = React.useRef(signature);
  const timer = React.useRef<number | undefined>(undefined);

  const settleIn = React.useCallback((ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setEditing(false), ms);
  }, []);

  React.useEffect(() => {
    if (previous.current === signature) return;
    previous.current = signature;
    if (!useLocalAgentStore.getState().running) return;
    setEditing(true);
    settleIn(SETTLE_MS);
  }, [signature, settleIn]);

  React.useEffect(() => {
    if (!running) setEditing((now) => { if (now) settleIn(FINISH_MS); return now; });
  }, [running, settleIn]);

  React.useEffect(() => () => window.clearTimeout(timer.current), []);
  return editing;
}
