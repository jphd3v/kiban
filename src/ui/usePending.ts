import { useCallback, useRef, useState } from 'react';

/** Runs `work` and says while it is under way; a second press during that time does nothing. */
export function usePending(work: () => Promise<unknown>): [run: () => void, pending: boolean] {
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const run = useCallback(() => {
    if (running.current) return;
    running.current = true;
    setPending(true);
    void work().finally(() => {
      running.current = false;
      setPending(false);
    });
  }, [work]);
  return [run, pending];
}
