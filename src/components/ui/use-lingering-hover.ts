import * as React from 'react';

/**
 * Whether the pointer is over an element, staying true a moment after it leaves (so what it shows can
 * fade out). Spread `handlers` on the element.
 */
export function useLingeringHover(lingerMs = 200) {
  const [hovered, setHovered] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  React.useEffect(() => () => clearTimeout(timer.current), []);
  const onEnter = React.useCallback(() => {
    clearTimeout(timer.current);
    setHovered(true);
  }, []);
  const onLeave = React.useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setHovered(false), lingerMs);
  }, [lingerMs]);
  return { hovered, onEnter, onLeave };
}
