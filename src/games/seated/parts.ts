/**
 * What every seated game keeps and loads the same way, made from its id, its backend and its
 * rules: its backend on the shell's connection, its online play for the shell, the game on this
 * phone, its card's summary and its results for Stats.
 */
import { build } from '../../config';
import type { Api } from '../../net/api';
import { seatedOnline, type SeatedApi, type SeatedRow } from '../../net/seated';
import { seatedFamily, seatedStats } from '../../results/stats';
import type { GameSummary, StatsSource } from '../types';
import type { Saved, SeatedState } from './types';

/** Finished games against the bot on this phone, counted before each game was kept as a record. */
interface BotRecord {
  won: number;
  lost: number;
  drawn: number;
}

export function seatedParts<C extends string, Row extends SeatedRow<C>, A extends SeatedApi<C, Row>, G extends SeatedState<C>>(
  id: string,
  Backend: new (...args: ConstructorParameters<Parameters<Api['extend']>[0]>) => A,
  replay: (moves: readonly never[]) => G,
) {
  const gameKey = `${id}.game`;
  /** The game's backend on the shell's connection, in its own schema. */
  const api = (connection: Api): A => connection.extend(Backend, build.supabase?.gameSchemas[id]);

  /** The game kept on this phone and the position it reaches, or null when there is none or it no longer replays. */
  const load = (): { saved: Saved<C>; game: G } | null => {
    try {
      const saved = JSON.parse(localStorage.getItem(gameKey) ?? 'null') as Saved<C> | null;
      if (!saved || (saved.opponent !== 'bot' && saved.opponent !== 'human') || !Array.isArray(saved.moves)) return null;
      return { saved, game: replay(saved.moves as never[]) };
    } catch {
      return null;
    }
  };
  const save = (saved: Saved<C>) => {
    try {
      localStorage.setItem(gameKey, JSON.stringify(saved));
    } catch {
      // A full or unavailable store only loses the game on a restart.
    }
  };
  /** The games against the bot counted before records were kept, where a version of the app counted them. */
  const earlier = (): BotRecord | undefined => {
    try {
      const r = JSON.parse(localStorage.getItem(`${id}.record`) ?? 'null') as Partial<BotRecord> | null;
      return r ? { won: r.won ?? 0, lost: r.lost ?? 0, drawn: r.drawn ?? 0 } : undefined;
    } catch {
      return undefined;
    }
  };

  return {
    api,
    load,
    save,
    /** The game's online play, for the shell: its games are loaded through its schema with each family refresh. */
    online: seatedOnline<C, Row>(api),
    /** The game has a game to continue: an unfinished one on this phone. */
    summary: (): GameSummary => {
      const kept = load();
      return kept && !kept.game.result && kept.game.moves.length > 0
        ? { inProgress: true, opponent: kept.saved.opponent }
        : { inProgress: false };
    },
    /** The game's results for Stats: its games on this phone and the member's online ones. */
    stats: ({ account, connection, me }: StatsSource) =>
      seatedStats(id, connection && account && me ? { api: api(connection), me } : null, earlier()),
    /** The family's finished online games of this game. */
    family: async ({ connection }: StatsSource) => (connection ? seatedFamily(id, api(connection)) : { games: [] }),
  };
}
