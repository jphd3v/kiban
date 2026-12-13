import { useEffect, useMemo, useState } from 'react';
import { FinishedGame, replayFinished } from '../../go/finished';
import { gameRecord } from '../../go/record';
import { positionAt } from '../../go/replay';
import { Color, GameState, newGame, resumePlay } from '../../go/rules';
import { Action, actingColor, aiColor, canFixDead, canRedo, canUndo, isAiTurn, Session } from '../../go/session';
import type { Lobby, LobbyState } from './online/lobby';
import { BOT_AVATAR } from '../../ui/avatars';
import { illegalText, Who } from './copy';
import { t } from '../../ui/i18n';
import { loadSeenMoves, saveSeenMoves, type Profile } from './prefs';
import { resignWarningText, resultText, statusText, whoIs } from './gameText';
import { OnlineMatch, rematchFor } from './onlineMatch';
import { onlineStatus } from './onlineText';

/** A button in the control row: whether it can be tapped now, and what it does. */
export interface Control {
  enabled: boolean;
  run: () => void;
}

/** The control row under the board, as the game on screen offers it. */
export interface Controls {
  /** `none` while an online game is not yet the player's to act in. */
  stage: 'none' | 'waiting' | 'playing' | 'scoring' | 'over';
  pass: Control;
  resume: Control;
  /** `nudge`: draw the eye to Count once nothing on the board is left to check. */
  accept: Control & { label: string; nudge: boolean };
  /** New game, or an online rematch; null when there is none. */
  again: { label: string; run: () => void; icon?: 'refresh' | 'checkmark' } | null;
  /** Undo and redo for the game on this phone; online, back and forward through the played moves. */
  undo?: Control & { label: string };
  redo?: Control & { label: string };
  /** Back to the latest move, while an online game shows an earlier one. */
  latest?: Control;
  replay?: () => void;
  /** Cancelling an online game nobody has joined yet. */
  cancel?: Control;
}

/**
 * The game on screen as the screen needs it, whichever game that is: the game on this phone or an
 * online one. Everything that differs between the two is decided here, so the screen asks once.
 */
export interface ShownGame {
  /** Changes when another game is shown, so nothing on screen takes the switch for a move. */
  key: string;
  game: GameState;
  /** The game itself is on the board; an online game shows an empty board while it loads. */
  loaded: boolean;
  /** The player holding the phone, or null face to face. */
  viewer: Color | null;
  /** Two players sit across the phone from each other. */
  facing: boolean;
  /** The bot's colour in a game against it. */
  bot: Color | null;
  who: (c: Color) => Who;
  nameOf: (c: Color) => string;
  avatarOf: (c: Color) => string | null;
  /** The family member in a seat of an online game; null in games on this phone. */
  memberOf: (c: Color) => string | null;
  /** The player at the phone may move now. */
  canPlay: boolean;
  /** The bot is searching for its move. */
  thinking: boolean;
  /** A move is awaited from the other side: the bot, the other phone, or this phone's move on its way. */
  waiting: boolean;
  /** The status line; `quiet` leaves out a refused move, which a note over the board explains instead. */
  status: (preview: number | null, quiet?: boolean) => string;
  /** The status line reports a problem. */
  warning: boolean;
  /** Whose turn it is is all the status line would say, which the player cards already show. */
  plainTurn: (preview: number | null) => boolean;
  /** The result, once there is one to show. */
  result: { title: string; subtitle: string } | null;
  /** A new object for every refused move, and its explanation. */
  refusal: object | null;
  refusedText: () => string | null;
  /** What a tap on the board does now; `latest` goes back to the latest move from an earlier one. */
  tapMode: 'ignore' | 'play' | 'mark' | 'latest';
  tap: (point: number) => void;
  controls: Controls;
  /** What resigning would mean, or null when there is nothing to resign. */
  resignWarning: string | null;
  resign: () => void;
  /** Another game with the same settings; absent online. */
  newGame?: () => void;
  /** Back from the result to marking dead stones; absent when that is not possible. */
  fixDead?: () => void;
  /** The latest change undid or redid a move, which the board shows differently from a new one. */
  undone: boolean;
  redone: boolean;
  /** An online game shows an earlier position, only to look at. */
  lookingBack: boolean;
  /** A new object for each move that arrives while the player looks back. */
  arrival: object | null;
  /** The other side's moves chime, as they arrive while the player waits. */
  chimeForOpponent: boolean;
  /** Whether the online game reached the server last time; null for the game on this phone. */
  reachable: boolean | null;
  /** What a report about this game carries besides the screen. */
  report: Record<string, unknown>;
  /** What the score estimate is kept for: it starts again for another game. */
  estimateKey: unknown;
}

/** The game on this phone. */
function sessionGame(d: {
  session: Session;
  dispatch: (a: Action) => void;
  lastAction: Action['type'] | null;
  profile: Profile;
  onNewGame: () => void;
}): ShownGame {
  const { session, dispatch } = d;
  const { game } = session;
  const bot = aiColor(session);
  const thinking = isAiTurn(session);
  const facing = session.settings.opponent === 'human';
  const last = game.moves[game.moves.length - 1];
  const who = (c: Color) => whoIs(session, c);
  return {
    key: 'offline',
    game,
    loaded: true,
    viewer: bot ? session.settings.humanColor : null,
    facing,
    bot,
    who,
    nameOf: (c) =>
      bot
        ? c === bot
          ? session.settings.botModel === 'own'
            ? t('Your own bot')
            : t('Bot')
          : d.profile.name?.trim() || t('You')
        : c === 'black'
          ? t('Black')
          : t('White'),
    // Face to face neither seat is the phone's owner, so neither card shows the owner's avatar.
    avatarOf: (c) => (bot ? (c === bot ? BOT_AVATAR : (d.profile.avatar ?? null)) : null),
    memberOf: () => null,
    canPlay: game.phase === 'playing' && !thinking,
    thinking,
    waiting: thinking,
    status: (preview, quiet) => statusText(quiet ? { ...session, lastIllegal: undefined } : session, preview, facing),
    warning: false,
    plainTurn: (preview) => thinking || (preview === null && last?.kind !== 'pass'),
    result: game.result ? resultText(game, who) : null,
    refusal: session.lastIllegal ? session : null,
    refusedText: () => (session.lastIllegal ? illegalText(session.lastIllegal) : null),
    tapMode: 'play',
    tap: (point) => dispatch({ type: 'tap', point }),
    controls: {
      stage: game.phase,
      pass: { enabled: !thinking, run: () => dispatch({ type: 'pass' }) },
      resume: { enabled: true, run: () => dispatch({ type: 'resume' }) },
      accept: {
        label: t('Count'),
        enabled: !session.guessing,
        nudge: !session.guessing && !game.unsure?.size,
        run: () => dispatch({ type: 'accept' }),
      },
      again: { label: t('New game'), run: d.onNewGame },
      undo: { label: t('Undo'), enabled: canUndo(session), run: () => dispatch({ type: 'undo' }) },
      redo: { label: t('Redo'), enabled: canRedo(session), run: () => dispatch({ type: 'redo' }) },
    },
    resignWarning: game.phase === 'over' ? null : resignWarningText(who(actingColor(session))),
    resign: () => dispatch({ type: 'resign' }),
    newGame: d.onNewGame,
    fixDead: canFixDead(session) ? () => dispatch({ type: 'fixDead' }) : undefined,
    undone: d.lastAction === 'undo',
    redone: d.lastAction === 'redo',
    lookingBack: false,
    arrival: null,
    chimeForOpponent: false,
    reachable: null,
    report: { mode: session.settings.opponent, game: gameRecord(game).slice(-24000) },
    estimateKey: session.history[0] ?? session.game,
  };
}

/**
 * What an online game shows besides its latest position: an earlier one the player steps back to, only
 * to look at, or the one before the other player's last move while that move plays again on opening.
 */
interface LookBack {
  /** The earlier position on the board, or null at the latest. */
  at: GameState | null;
  /** The other player's last move is about to play again: the position before it shows meanwhile, unmarked. */
  replaying: boolean;
  /** How many moves the board shows, and how many were played. */
  n: number;
  total: number;
  /** The latest change stepped back or forward. */
  step: 'back' | 'forward' | null;
  arrival: object | null;
  back: Control;
  forward: Control;
  latest: () => void;
  replay: () => void;
}

/** An online game, from this phone's seat. */
function onlineGame(d: {
  online: OnlineMatch;
  look: LookBack;
  placeholder: GameState;
  lobby: Lobby | null;
  lobbyState: LobbyState | null;
  profile: Profile;
  me: { name: string } | null;
  onOpened: (gameId: string | null) => void;
  onCancelled: () => void;
}): ShownGame {
  const { online, lobby, lobbyState, look } = d;
  const { view, ready } = online;
  const looking = !!look.at && !look.replaying;
  const seat = ready?.you ?? null;
  const row = view.kind !== 'loading' ? view.row : null;
  const state = view.kind === 'ready' || view.kind === 'stopped' ? view.state : null;
  const latest = state?.game ?? d.placeholder;
  const game = look.at ?? latest;
  // Only the latest position can be played; an earlier one is only looked at.
  const turn = look.at ? undefined : ready?.turn;
  const nameOf = (c: Color) => (row && lobbyState?.nameOf(row[c])) || (c === 'black' ? t('Black') : t('White'));
  const who = (c: Color): Who => (c === seat ? 'you' : { name: nameOf(c) });
  const refused = !!online.refusal;
  const last = latest.moves[latest.moves.length - 1];
  const send = (event: Parameters<OnlineMatch['send']>[0]) => void online.send(event);
  const accepted = !!(seat && ready?.state.accepted[seat]);
  const rematch =
    seat && ready && latest.result
      ? rematchFor({
          you: seat,
          winner: latest.result.winner,
          size: latest.size,
          handicap: ready.state.meta.handicap,
          myRating: d.profile.rating,
          theirRating: online.theirRating,
        })
      : null;
  return {
    key: `online:${online.id}:${view.kind}`,
    game,
    loaded: !!state,
    viewer: seat,
    facing: false,
    bot: null,
    who,
    nameOf,
    avatarOf: (c) => (row ? (lobbyState?.avatarOf(row[c]) ?? null) : null),
    memberOf: (c) => row?.[c] ?? null,
    canPlay: turn === 'yours' && !online.busy,
    thinking: false,
    waiting: online.busy || turn === 'theirs',
    status: (preview, quiet) =>
      looking
        ? t('Looking back: move {n} of {total}', { n: look.n, total: look.total })
        : onlineStatus(view, { error: quiet && refused ? '' : online.error, preview: preview !== null, nameOf }),
    warning: !looking && ((!!online.error && !refused) || view.kind === 'stopped'),
    // While the other player's last move is about to play again, the screen is as it was before it came.
    plainTurn: (preview) =>
      look.replaying ||
      (!look.at && (!online.error || refused) && ((turn === 'yours' && preview === null && last?.kind !== 'pass') || turn === 'theirs')),
    result: ready && game.result ? resultText(game, who) : null,
    refusal: online.refusal,
    refusedText: () => online.error || null,
    tapMode: looking ? 'latest' : !seat || online.busy ? 'ignore' : turn === 'scoring' ? 'mark' : turn === 'yours' ? 'play' : 'ignore',
    tap: (point) => {
      if (looking) return look.latest();
      if (!seat) return;
      send(turn === 'scoring' ? { kind: 'mark', color: seat, point } : { kind: 'play', color: seat, point });
    },
    controls: {
      stage: !seat || !ready ? 'none' : ready.turn === 'yours' || ready.turn === 'theirs' ? 'playing' : ready.turn,
      pass: { enabled: turn === 'yours' && !online.busy, run: () => seat && send({ kind: 'pass', color: seat }) },
      resume: { enabled: !online.busy, run: () => seat && send({ kind: 'resume', color: seat }) },
      accept: {
        label: accepted ? t('Waiting for agreement') : t('Count'),
        enabled: !online.busy && !accepted,
        nudge: !accepted && !ready?.state.game.unsure?.size,
        run: () => seat && send({ kind: 'accept', color: seat }),
      },
      undo: { label: t('Back'), ...look.back },
      redo: { label: t('Forward'), ...look.forward },
      replay: !look.at && !online.busy && latest.phase === 'playing' && last && ready ? look.replay : undefined,
      latest: looking ? { enabled: true, run: look.latest } : undefined,
      again: rematch
        ? {
            label:
              rematch.handicap === 1
                ? t('Rematch with 1 stone')
                : rematch.handicap
                  ? t('Rematch with {n} stones', { n: rematch.handicap })
                  : t('Rematch'),
            run: () => void lobby?.create(latest.size, rematch.seat, rematch.handicap).then(d.onOpened),
          }
        : null,
      cancel: {
        enabled: !online.busy && !lobbyState?.busy,
        run: () =>
          void lobby?.cancel(online.id).then((cancelled) => {
            if (cancelled) d.onCancelled();
          }),
      },
    },
    resignWarning: seat && ready && latest.phase !== 'over' ? resignWarningText('you') : null,
    resign: () => seat && send({ kind: 'resign', color: seat }),
    undone: look.step === 'back',
    redone: look.step === 'forward',
    lookingBack: looking,
    arrival: look.arrival,
    // Stepping forward through the other player's moves is not their move arriving.
    chimeForOpponent: !look.step,
    reachable: online.reachable,
    report: {
      mode: 'online',
      player_name: d.me?.name,
      game_id: online.id,
      events: state?.events.slice(-100),
      ...(looking ? { looking_at: look.n } : {}),
    },
    estimateKey: online.id,
  };
}

/** A finished game from the player's list, replayed from its record: nothing in it can be played. */
function reviewGame(d: {
  record: FinishedGame;
  game: GameState;
  lobbyState: LobbyState | null;
  profile: Profile;
  onDone: () => void;
}): ShownGame {
  const { record, game } = d;
  const { mode, you, opponent } = record.meta;
  const bot = mode === 'bot' && you ? (you === 'black' ? 'white' : 'black') : null;
  const opponentName = (opponent && d.lobbyState?.nameOf(opponent)) || t('Opponent');
  const who = (c: Color): Who => (c === you ? 'you' : bot ? 'bot' : mode === 'online' ? { name: opponentName } : c);
  const none = { enabled: false, run: () => {} };
  return {
    key: `review:${record.id}`,
    game,
    loaded: true,
    viewer: you,
    facing: false,
    bot,
    who,
    nameOf: (c) =>
      c === you
        ? d.profile.name?.trim() || t('You')
        : bot
          ? record.meta.bot?.model === 'own'
            ? t('Your own bot')
            : t('Bot')
          : mode === 'online'
            ? opponentName
            : c === 'black'
              ? t('Black')
              : t('White'),
    avatarOf: (c) =>
      c === you
        ? (d.profile.avatar ?? null)
        : bot
          ? BOT_AVATAR
          : mode === 'online' && opponent
            ? (d.lobbyState?.avatarOf(opponent) ?? null)
            : null,
    memberOf: (c) => (mode === 'online' && c !== you ? (opponent ?? null) : null),
    canPlay: false,
    thinking: false,
    waiting: false,
    status: () => t('Game over'),
    warning: false,
    plainTurn: () => false,
    result: resultText(game, who),
    refusal: null,
    refusedText: () => null,
    tapMode: 'ignore',
    tap: () => {},
    controls: {
      stage: 'over',
      pass: none,
      resume: none,
      accept: { ...none, label: t('Count'), nudge: false },
      again: { label: t('Done'), run: d.onDone, icon: 'checkmark' },
    },
    resignWarning: null,
    resign: () => {},
    undone: false,
    redone: false,
    lookingBack: false,
    arrival: null,
    chimeForOpponent: false,
    reachable: null,
    report: { mode: 'review', record: record.id },
    estimateKey: record.id,
  };
}

/** A finished game under review, else the online game when one is open, otherwise the game on this phone. */
export function useShownGame(d: {
  session: Session;
  dispatch: (a: Action) => void;
  lastAction: Action['type'] | null;
  online: OnlineMatch | null;
  lobby: Lobby | null;
  lobbyState: LobbyState | null;
  profile: Profile;
  me: { name: string } | null;
  onNewGame: () => void;
  /** An online game was created, by a rematch; null when it could not be. */
  onOpened: (gameId: string | null) => void;
  /** The online game nobody had joined was cancelled. */
  onCancelled: () => void;
  /** A kept game opened from the player's list, with what Done does. */
  review: { record: FinishedGame; onDone: () => void } | null;
  /** The game is on screen, not covered by the menu. */
  onScreen: boolean;
}): ShownGame {
  const placeholder = useMemo(() => newGame(9), []);
  const { online, lobby, lobbyState } = d;
  const look = useLookBack(online, d.onScreen);
  const row = online && online.view.kind !== 'loading' ? online.view.row : null;
  // A player who has just joined is not in the lobby yet; look them up once.
  const unknownSeats = [row?.black, row?.white].filter((id) => id && !lobbyState?.nameOf(id)).join(',');
  useEffect(() => {
    if (unknownSeats) void lobby?.refresh();
  }, [unknownSeats, lobby]);
  const record = d.review?.record;
  const reviewed = useMemo(() => {
    const replay = record && replayFinished(record);
    return replay?.ok ? replay.game : null;
  }, [record]);
  if (d.review && reviewed) return reviewGame({ ...d, ...d.review, game: reviewed });
  return online ? onlineGame({ ...d, online, placeholder, look }) : sessionGame(d);
}

/** How long the board shows the position before the other player's last move, when a game opens, before that move plays. */
const REPLAY_MS = 600;

/** An earlier position as the board shows it: play went on after any two passes before it, so it shows as play, not marking. */
const earlier = (game: GameState, n: number) => {
  const at = positionAt(game, n);
  return at.phase === 'scoring' ? resumePlay(at) : at;
};

/**
 * Looking back through an online game's moves, and replaying the other player's last move once when the
 * game comes on screen after they moved. Local to the phone: nothing of it is sent.
 */
function useLookBack(online: OnlineMatch | null, onScreen: boolean): LookBack {
  const ready = online?.ready ?? null;
  const latest = ready?.state.game ?? null;
  const total = latest?.moves.length ?? 0;
  // `from` is the latest position a step was taken against: a move arriving after it is not part of the step.
  const [look, setLook] = useState<{
    id: string;
    n: number | null;
    replay: boolean;
    step: 'back' | 'forward' | null;
    from: GameState | null;
  } | null>(null);
  const playing = ready?.turn === 'yours' || ready?.turn === 'theirs';
  const mine = online && look?.id === online.id ? look : null;
  const n = mine && mine.n !== null && mine.n < total && (playing || (mine.replay && ready?.turn !== 'over')) ? mine.n : null;
  const replaying = !!mine?.replay && n !== null;
  const step = mine?.step && mine.from === latest ? mine.step : null;
  const at = useMemo(() => (latest && n !== null ? earlier(latest, n) : null), [latest, n]);

  // Each time the game comes on screen, the other player's last move plays again if the player hasn't seen it.
  const watching = onScreen && ready && online ? online.id : null;
  const [decided, setDecided] = useState<string | null>(null);
  if (watching !== decided) {
    setDecided(watching);
    const last = latest?.moves[total - 1];
    const unseen =
      !!watching &&
      !!ready?.you &&
      !!last &&
      last.kind !== 'resign' &&
      last.color !== ready.you &&
      ready.turn !== 'over' &&
      (loadSeenMoves(watching) ?? 0) < total;
    if (watching && (n === null || replaying))
      setLook(unseen ? { id: watching, n: total - 1, replay: true, step: null, from: latest } : null);
  } else if (watching && replaying && mine?.from && total > mine.from.moves.length) {
    setLook({ ...mine, n: total - 1, step: null, from: latest });
  }
  useEffect(() => {
    if (!watching || !replaying) return;
    const timer = setTimeout(
      () => setLook((l) => (l?.step === 'back' ? { ...l, n: null, replay: false, step: 'forward' } : null)),
      REPLAY_MS,
    );
    return () => clearTimeout(timer);
  }, [watching, replaying, total]);
  useEffect(() => {
    if (watching && n === null) saveSeenMoves(watching, total);
  }, [watching, n, total]);

  const [arrived, setArrived] = useState<{ latest: GameState | null; note: object | null }>({ latest, note: null });
  if (arrived.latest !== latest) {
    const before = arrived.latest;
    const came = n !== null && !replaying && !!before && !!latest && latest.moves.length > before.moves.length;
    setArrived({ latest, note: came ? {} : arrived.note });
  }

  const shown = n ?? total;
  const goTo = (to: number | null, dir: 'back' | 'forward') =>
    online && setLook({ id: online.id, n: to !== null && to < total ? to : null, replay: false, step: dir, from: latest });
  return {
    at,
    replaying,
    n: shown,
    total,
    step,
    arrival: arrived.note,
    back: { enabled: playing && !replaying && shown > 1, run: () => goTo(shown - 1, 'back') },
    forward: { enabled: n !== null && !replaying, run: () => goTo(shown + 1, 'forward') },
    latest: () => goTo(null, 'forward'),
    replay: () => online && setLook({ id: online.id, n: total - 1, replay: true, step: 'back', from: latest }),
  };
}
