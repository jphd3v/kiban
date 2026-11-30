import { useEffect, useRef } from 'react';
import { build } from '../../config';
import { finishedGame } from '../../go/finished';
import { botRating } from '../../go/rating';
import { GameState, RULES_VERSION } from '../../go/rules';
import { encodeMoves, GameMeta, savedGame } from '../../go/saved';
import { botLevel, botNetOf, ratedAfter, Session } from '../../go/session';
import { installId } from '../../results/finished';
import { randomId } from '../../ui/prefs';
import { forgetOwn } from './ownBot';
import { addFinished, KeptGame, loadGameMeta, Profile, saveGame } from './prefs';

/**
 * Keeps the game on this phone: saved after every move, since Android may stop the app at any time in
 * the background, and once finished kept as a record until the server has it, with the rating it moved.
 * A game in which the Coach was on during one of the player's turns (`coachOn`) moves no rating; the
 * returned `coached` says so for the game on this phone. Nor does a game against the bot in which the player
 * took a move back: `takeBack` marks it before the undo, and `tookBack` says so. `ratedFrom` is the rating
 * the finished game on this phone started from, when it moved the rating.
 */
/**
 * Notes the moves the game has now against those last seen: the time of each new move, and a takeback
 * (undo) with the moves it took off. A game begun before times were kept stays without them.
 */
function trackMoves(m: GameMeta & { last?: number[] }, moves: number[], now: number) {
  const last = m.last ?? moves;
  m.last = moves;
  let kept = 0;
  while (kept < moves.length && kept < last.length && moves[kept] === last[kept]) kept++;
  const at = m.startedAt ? Math.max(0, now - Date.parse(m.startedAt)) : undefined;
  const times = m.moveTimes;
  if (last.length > kept) {
    m.takebacks = [
      ...(m.takebacks ?? []),
      { from: kept, moves: last.slice(kept), ...(times ? { times: times.slice(kept) } : {}), ...(at !== undefined ? { at } : {}) },
    ];
  }
  if (!times) return;
  times.length = Math.min(times.length, kept);
  const floor = times[times.length - 1] ?? 0;
  for (let i = kept; i < moves.length; i++) times.push(Math.max(floor, at ?? 0));
}

export function useGameRecord(
  session: Session,
  /** The account the phone is signed in to: a game finished signed in is that player's. */
  player: string | undefined,
  profile: Profile,
  setProfile: (p: Profile) => void,
  setKept: (games: KeptGame[]) => void,
  coachOn: boolean,
): { coached: boolean; tookBack: boolean; ratedFrom: number | null; takeBack: () => void } {
  // The game's id, when its first move was made, and the rating it started with. A finished game
  // against the bot moves the rating once; a recount after fixing dead stones recalculates from the
  // rating the game started with and replaces the game's record.
  const restoredMeta = useRef(loadGameMeta());
  const gameMeta = useRef<{ start: GameState; before: Profile; recorded: GameState | null; last?: number[] } & GameMeta>(null);
  const rated = useRef<{ game: GameState; from: number } | null>(null);
  useEffect(() => {
    const start = session.history[0] ?? session.game;
    if (gameMeta.current?.start !== start) {
      const restored = restoredMeta.current;
      const meta = restored ?? { id: randomId(), startedAt: null };
      restoredMeta.current = null;
      const moves = encodeMoves(session.game.moves);
      // Times are kept from the first move, or from a saved game that has them for every move.
      const timed = restored ? restored.moveTimes?.length === moves.length : moves.length === 0;
      gameMeta.current = { start, before: profile, recorded: null, ...meta, ...(timed ? { moveTimes: meta.moveTimes ?? [] } : {}) };
      if (!timed) delete gameMeta.current.moveTimes;
    }
    const m = gameMeta.current;
    const clock = Date.now();
    if (!m.startedAt && session.game.moves.length > 0) m.startedAt = new Date(clock).toISOString();
    trackMoves(m, encodeMoves(session.game.moves), clock);
    if (coachOn && session.game.phase === 'playing') m.coached = true;
    const after = m.coached || m.tookBack ? null : ratedAfter(session, m.before);
    if (session.game.phase === 'over' && m.recorded !== session.game) {
      m.recorded = session.game;
      const vsBot = session.settings.opponent === 'ai';
      const record = finishedGame(session.game, {
        id: m.id,
        mode: vsBot ? 'bot' : 'face_to_face',
        rules: RULES_VERSION,
        startedAt: m.startedAt,
        endedAt: new Date().toISOString(),
        player,
        you: vsBot ? session.settings.humanColor : null,
        coached: m.coached,
        tookBack: vsBot && m.tookBack,
        moveTimes: m.moveTimes,
        takebacks: m.takebacks,
        utcOffset: -new Date(m.startedAt ?? Date.now()).getTimezoneOffset(),
        app: {
          build: build.build,
          variant: build.variant,
          version: build.version,
          versionCode: build.versionCode,
          ...(build.commit ? { commit: build.commit } : {}),
        },
        install: installId(),
        ...(vsBot
          ? {
              bot: {
                level: botLevel(session.settings),
                net: botNetOf(session.settings),
                ...(session.settings.botModel ? { model: session.settings.botModel } : {}),
                ...(session.settings.botModel && session.settings.botSteady ? { steady: true as const } : {}),
                ...(session.settings.botModel && session.settings.botLearned ? { learned: { ...session.settings.botLearned } } : {}),
              },
            }
          : {}),
        ...(after
          ? {
              rating: {
                before: m.before.rating,
                after: after.rating,
                opponent: botRating(botLevel(session.settings), session.game.size, botNetOf(session.settings)),
              },
            }
          : {}),
      });
      if (record) {
        setKept(addFinished(record));
        forgetOwn();
      }
      // Only a new result moves the rating, so starting the rating again afterwards sticks.
      rated.current = after ? { game: session.game, from: m.before.rating } : null;
      if (after) setProfile({ ...profile, ...after });
    }
  }, [session, player, profile, setProfile, setKept, coachOn]);
  useEffect(() => saveGame(savedGame(session, gameMeta.current ?? undefined)), [session, coachOn]);
  return {
    coached: !!gameMeta.current?.coached,
    tookBack: !!gameMeta.current?.tookBack,
    ratedFrom: rated.current?.game === session.game ? rated.current.from : null,
    takeBack: () => {
      if (gameMeta.current && session.settings.opponent === 'ai') gameMeta.current.tookBack = true;
    },
  };
}
