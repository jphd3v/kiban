import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { instant } from '../../go/finished';
import { Level, withLevel } from '../../go/rating';
import type { Account, Api } from '../../net/api';
import {
  GoProfile,
  hasGoProfile,
  KeptGame,
  loadFinished,
  loadGoProfile,
  loadHistoryHolder,
  Profile,
  saveGoProfile,
  takeStartPending,
} from './prefs';
import { listed, ratingWithUnsent } from './history';
import { goHistory, HistoryState } from './historySync';
import type { GameScreenProps } from '../types';

/** A profile whose rating never started again: all its rated games count. */
const ALWAYS = '1970-01-01T00:00:00.000Z';

/**
 * Go's side of the player holding the phone: level, rating and finished games. There is one set per
 * phone; signing in links them to an account so the family sees the same level and rating, and the
 * same finished games on each of the account's phones. The name and animal are the `identity`'s.
 */
export function usePlayer({
  account,
  connection,
  identity: who,
  startChoices,
}: {
  account: Account | null;
  /** The shell's connection, which Go's history sync is shared on. */
  connection: Api | null;
  identity: GameScreenProps['identity'];
  startChoices: (level: Level) => void;
}) {
  const owner = account?.id;
  // The account's level arrives in an effect; the latest function is called, without re-running it.
  const start = useRef(startChoices);
  start.current = startChoices;
  const [go, setGoState] = useState<GoProfile>(loadGoProfile);
  const setGo = useCallback((g: GoProfile) => {
    saveGoProfile(g);
    setGoState(g);
  }, []);
  const profile: Profile = useMemo(() => ({ ...who.identity, ...go }), [who.identity, go]);
  /** The rating and level change here; the name and animal change only through the identity. */
  const setProfile = useCallback(
    (p: Profile) =>
      setGo({
        level: p.level,
        rating: p.rating,
        games: p.games,
        ...(p.ratingSince ? { ratingSince: p.ratingSince } : {}),
        ...(p.unsent ? { unsent: true as const } : {}),
      }),
    [setGo],
  );
  const latest = useRef(profile);
  latest.current = profile;
  const [allKept, setAllKept] = useState(loadFinished);

  const history = useMemo(() => (connection && owner ? goHistory(connection, owner) : null), [owner, connection]);
  const [synced, setSynced] = useState<HistoryState | null>(null);
  useEffect(() => {
    setSynced(null);
    if (!history) return;
    const heard = (s: HistoryState) => {
      setAllKept([...s.kept]);
      if (s.synced) setSynced(s);
    };
    heard(history.state());
    // The shell runs the sync, at its moments, and stops it when the account changes.
    return history.subscribe(heard);
  }, [history]);
  // The level chosen last, on any of the account's phones, wins. The rating is the server's, worked
  // out from the games it has, moved by the ones this phone has still to send.
  const reported = useRef<string | null>(null);
  const clearUnsent = useCallback(
    (since: string) => {
      const { unsent, ...rest } = latest.current;
      if (unsent && rest.ratingSince === since) setProfile(rest);
    },
    [setProfile],
  );
  useEffect(() => {
    const server = synced?.me;
    if (!history || !owner || !server) return;
    const p = latest.current;
    const mine = instant(p.ratingSince ?? ALWAYS) ?? 0;
    const theirs = server.level && server.rating_since !== null ? instant(server.rating_since) : null;
    // A player who hasn't given their level yet has none to tell: the default would pass for their answer.
    if (!server.level && !hasGoProfile()) return;
    if (!server.level || server.rating === null || theirs === null || (p.unsent && mine > theirs)) {
      const since = p.ratingSince ?? ALWAYS;
      const key = `${server.id} ${p.level} ${since}`;
      if (reported.current === key) return;
      reported.current = key;
      void history.reportLevel(p.level, since).then((told) => {
        if (!told && reported.current === key) reported.current = null;
        if (told) clearUnsent(since);
      });
      return;
    }
    const { rating, games } = ratingWithUnsent(
      { rating: server.rating, rated_games: server.rated_games, rating_since: server.rating_since! },
      synced.kept,
      owner,
    );
    const next: Profile = { ...p, level: server.level, ratingSince: server.rating_since!, rating, games };
    delete next.unsent;
    // A player back on a new phone starts its choices from the level their account brings.
    if (takeStartPending()) start.current(server.level);
    if (next.level !== p.level || next.ratingSince !== p.ratingSince || next.rating !== p.rating || next.games !== p.games || p.unsent)
      setProfile(next);
    // The level the player gives runs this again, so an answer given after the account's sync still reaches it.
  }, [history, owner, synced, setProfile, clearUnsent, go.level]);

  /** A finished game was kept on the phone: listed now, and sent when the account is in the family. */
  const setKept = useCallback(
    (games: KeptGame[]) => {
      setAllKept(games);
      void history?.sync();
    },
    [history],
  );
  // The games of the player whose games the phone holds; another account's unsent games wait unlisted.
  const kept = useMemo(() => listed(allKept, loadHistoryHolder()), [allKept]);
  /** The player chose a level: their rating starts again from it, on every phone of their account. */
  const restartRating = (level: Level): Profile => {
    const since = new Date().toISOString();
    const next = { ...withLevel(profile, level), ratingSince: since, unsent: true as const };
    setProfile(next);
    if (history) void history.reportLevel(level, since).then((told) => told && clearUnsent(since));
    return next;
  };
  return { profile, setProfile, restartRating, kept, setKept };
}
