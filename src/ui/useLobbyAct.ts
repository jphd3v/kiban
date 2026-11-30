import { useCallback, useRef, useState } from 'react';

/**
 * Play online's actions on the server (ask, create, join, cancel), one at a time. `working` names the one
 * in progress, so its button can show a spinner and the others stay off until the family has refreshed
 * and every list shows the outcome. A failure's words, from `problemText`, wait in `problem`.
 */
export function useLobbyAct<Api>(api: Api | null, refresh: () => Promise<unknown> | undefined, problemText: (e: unknown) => string) {
  const [working, setWorking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(false);
  const act = useCallback(
    async (key: string, work: (api: Api) => Promise<void>) => {
      if (!api || running.current) return;
      running.current = true;
      setWorking(key);
      setProblem(null);
      try {
        await work(api);
      } catch (e) {
        setProblem(problemText(e));
      }
      try {
        await refresh();
      } finally {
        running.current = false;
        setWorking(null);
      }
    },
    [api, refresh, problemText],
  );
  return { act, working, problem };
}
