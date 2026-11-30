import { useCallback, useEffect } from 'react';
import type { ComponentType } from 'react';
import type { AskOptions, AskOptionsProps, LiveGame, OnlineLoad } from '../net/onlineGames';
import { useLobbyAct } from '../ui/useLobbyAct';
import { lobbyProblemText } from './onlineText';
import type { IdentityState } from './useIdentity';

/** A game whose online games the shell lists: its name already translated, and the sides to ask with. */
export interface ListedGame {
  id: string;
  name: string;
  live: readonly LiveGame[];
  sides?: { labels: readonly [string, string]; first: string };
  /** The game's own choices when asking, under the side. */
  AskOptions?: ComponentType<AskOptionsProps>;
}

/** What waits for the player's answer in the inbox: an invitation, or a game on their move. */
export interface InboxItem {
  game: ListedGame;
  live: LiveGame;
  kind: 'invitation' | 'turn';
  /** The other member. */
  other: string | null;
  /** Since when it has waited: the invitation, or the other player's last move. */
  since: string;
}

/** The family's online games across the build's games, for the inbox and the Online page, and the actions on them. */
export interface OnlinePlay {
  me: string;
  games: readonly ListedGame[];
  inbox: readonly InboxItem[];
  /** The action waiting on the server (`join:<id>`, `cancel:<id>`, `ask`), or null. */
  working: string | null;
  problem: string | null;
  /** Joins, then calls `then` once the family has refreshed. */
  join: (game: string, id: string, then: () => void) => void;
  cancel: (game: string, id: string) => void;
  /** Opens a game for `invited`, or for anyone; resolves to its id, or null when it failed. */
  ask: (game: string, seat: 0 | 1, invited: string | null, options?: AskOptions) => Promise<string | null>;
  /** The game's last load, for its own choices when asking. */
  loaded: (game: string) => OnlineLoad | undefined;
}

/** The other member of a game, from `me`'s side. */
export const otherOf = (g: LiveGame, me: string) =>
  (g.seats[0] === me ? g.seats[1] : g.seats[0]) ?? (g.createdBy === me ? g.invited : g.createdBy);

/**
 * The online games of every game the shell lists, from the family's last refresh, while the player is in the
 * family; null otherwise. While `watching`, any change to them refreshes the family.
 */
export function useOnlinePlay(p: {
  identity: IdentityState;
  games: readonly { id: string; name: string; sides?: ListedGame['sides']; AskOptions?: ListedGame['AskOptions'] }[];
  /** Asks for notifications, once the player has an online game. */
  onPlaying: () => void;
  watching: boolean;
}): OnlinePlay | null {
  const { onlineGames, family, familyState } = p.identity;
  const me = familyState?.me?.id;
  const refresh = useCallback(() => family?.refresh(), [family]);
  const { act, working, problem } = useLobbyAct(onlineGames, refresh, lobbyProblemText);
  const listed = p.games.filter((g) => !!onlineGames?.actions(g.id));
  const ids = listed.map((g) => g.id).join(',');

  useEffect(() => {
    if (!p.watching || !onlineGames || !family) return;
    const stops = ids
      .split(',')
      .filter(Boolean)
      .map((id) => onlineGames.actions(id)!.watch(() => void family.refresh()));
    return () => stops.forEach((stop) => stop());
  }, [p.watching, onlineGames, family, ids]);

  const games = listed.map((g) => ({ ...g, live: onlineGames?.loaded(g.id)?.live ?? [] }));
  if (!me || !onlineGames) return null;
  const { onPlaying } = p;
  return {
    me,
    games,
    inbox: inboxOf(games, me),
    working,
    problem,
    join: (game, id, then) =>
      void act(`join:${id}`, async (o) => {
        await o.actions(game)!.join(id);
        onPlaying();
      }).then(() => {
        const g = onlineGames.loaded(game)?.live?.find((x) => x.id === id);
        if (g?.status === 'playing') then();
      }),
    cancel: (game, id) => void act(`cancel:${id}`, (o) => o.actions(game)!.cancel(id)),
    loaded: (game) => onlineGames.loaded(game),
    ask: async (game, seat, invited, options) => {
      let id: string | null = null;
      await act('ask', async (o) => {
        id = await o.actions(game)!.ask(seat, invited, options);
        onPlaying();
      });
      return id;
    },
  };
}

/** Invitations first, the newest first; then the games on the player's move, the longest waiting first. */
function inboxOf(games: readonly ListedGame[], me: string): InboxItem[] {
  const all = games.flatMap((game) =>
    game.live.flatMap((live): InboxItem[] => {
      if (live.status === 'open' && live.invited === me)
        return [{ game, live, kind: 'invitation', other: live.createdBy, since: live.createdAt }];
      if (live.status === 'playing' && live.toMove === me)
        return [{ game, live, kind: 'turn', other: otherOf(live, me), since: live.updatedAt }];
      return [];
    }),
  );
  const invitations = all.filter((i) => i.kind === 'invitation').sort((a, b) => b.since.localeCompare(a.since));
  const turns = all.filter((i) => i.kind === 'turn').sort((a, b) => a.since.localeCompare(b.since));
  return [...invitations, ...turns];
}
