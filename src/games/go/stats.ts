import { isNewer, type FinishedGame } from '../../go/finished';
import { rankName } from '../../go/rating';
import { familyGameOf, type FamilyLoad } from '../../results/family';
import type { GameStat, StatsLoad } from '../../results/stats';
import type { StatsSource } from '../types';
import { goApi } from './online/goApi';
import { listed } from './history';
import { loadFinished, loadHistoryHolder } from './prefs';

/** A Go record as Stats reads it. Go has no draws, and keeps no game left unfinished. */
export function statOfGo(g: FinishedGame): GameStat {
  const { you, mode, opponent } = g.meta;
  return {
    game: 'go',
    id: g.id,
    mode,
    outcome: you === null ? null : g.core.result.winner === you ? 'won' : 'lost',
    winner: g.core.result.winner,
    opponent: opponent ?? null,
    startedAt: g.startedAt,
    endedAt: g.endedAt,
    playMs: null,
    moves: g.core.moves.length,
    reason: g.core.result.reason,
    ...(g.meta.bot?.model === 'own' ? { ownBot: true as const } : {}),
  };
}

/** Go's results for Stats: the games listed on this phone, which hold the online ones once synced. */
export async function goStats(): Promise<StatsLoad> {
  const games = listed(loadFinished(), loadHistoryHolder()).flatMap(({ game }) => (isNewer(game) ? [] : [statOfGo(game)]));
  return { games };
}

/** The family's finished online Go games, and each member's rank, best rating first. */
export async function goFamily({ connection, members }: StatsSource): Promise<FamilyLoad> {
  if (!connection) return { games: [] };
  const api = goApi(connection);
  const [rows, players] = await Promise.all([api.familyFinished(), members.length ? api.players(members) : Promise.resolve([])]);
  const ratings = players
    .flatMap((p) => (p.rating === null || p.rated_games === 0 ? [] : [{ member: p.id, rating: p.rating, rank: rankName(p.rating) }]))
    .sort((a, b) => b.rating - a.rating);
  return { games: rows.flatMap((r) => familyGameOf('go', ['black', 'white'], r) ?? []), ratings };
}
