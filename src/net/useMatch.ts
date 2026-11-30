/** The online game open on the board: loaded from the server, followed, and played through it. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { isExpected } from './api';
import { seatOf, type SeatedApi, type SeatedRow } from './seated';

export interface Match<S extends string, Row, G> {
  row: Row;
  game: G;
  /** The player's seat, or null when they don't sit in the game. */
  seat: S | null;
}

/** Why the open game can't be shown: a newer app made it, or it didn't load. */
export type MatchProblem = 'newer' | 'failed';

/** How a game reads its events: the rules version it plays, and the position its stored events lead to. */
export interface MatchRules<G> {
  version: number;
  /** Throws on an event that is not a move of the game. Kept at module level, so the hook doesn't reload each render. */
  replay: (events: readonly unknown[]) => G;
}

export function useMatch<S extends string, Row extends SeatedRow<S>, G>(
  api: SeatedApi<S, Row> | null,
  id: string | null,
  me: string | undefined,
  rules: MatchRules<G>,
  /** A failure that isn't the phone being offline or signed out, with where it happened, for error reports. */
  onError: (e: unknown, where: string) => void = () => {},
) {
  const report = useRef(onError);
  report.current = onError;
  const [loaded, setLoaded] = useState<Omit<Match<S, Row, G>, 'seat'> | null>(null);
  const [problem, setProblem] = useState<MatchProblem | null>(null);
  // Only the latest load of the open game may land.
  const asked = useRef(0);

  // The seat follows from who the player is, so a game waits for that before it loads.
  const reload = useCallback(async () => {
    if (!api || !id || !me) return;
    const mark = ++asked.current;
    try {
      const { game: row, events } = await api.loadGame(id);
      if (mark !== asked.current) return;
      if (row.rules_version > rules.version) {
        setProblem('newer');
        return;
      }
      setLoaded({ row, game: rules.replay(events.map((e) => e.event)) });
      setProblem(null);
    } catch (e) {
      if (mark === asked.current) setProblem('failed');
      if (!isExpected(e)) report.current(e, 'load game');
    }
  }, [api, id, me, rules]);

  useEffect(() => {
    setLoaded(null);
    setProblem(null);
    if (!api || !id) return;
    const stop = api.watchGame(id, { change: () => void reload(), ready: () => void reload() });
    const app = AppState.addEventListener('change', (s) => s === 'active' && void reload());
    return () => {
      stop();
      app.remove();
    };
  }, [api, id, reload]);

  const match = useMemo<Match<S, Row, G> | null>(
    () => (loaded && api ? { ...loaded, seat: seatOf(api.seats, loaded.row, me) } : null),
    [loaded, api, me],
  );

  /** Moves are shown at once and sent; a refused one comes back undone with the next load. */
  const send = async (next: G | null, call: (n: number) => Promise<void>) => {
    if (!match) return;
    if (next) setLoaded({ row: match.row, game: next });
    try {
      await call(match.row.move_count + 1);
    } catch (e) {
      if (!isExpected(e)) report.current(e, 'send move');
      throw e;
    } finally {
      await reload();
    }
  };

  return { match, problem, reload, send };
}
