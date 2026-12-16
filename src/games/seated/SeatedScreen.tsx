/**
 * The screen of a seated game: the game on this phone against the bot or face to face, an online
 * game, or a finished one opened from Stats, with the ways to play over the board, Undo, looking
 * back, the players' cards, the menu and the game's record. The game gives its rules, wording and
 * board (`SeatedGame`); everything else is the same in every seated game.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlayerSheet, type CardOf } from '../../account/PlayerSheet';
import type { SeatedRow } from '../../net/seated';
import { useMatch } from '../../net/useMatch';
import { usePresence } from '../../net/usePresence';
import { reporter, useGameReport } from '../../report/install';
import { countLearned, learnFrom, ownTurn, type OwnModel } from '../../learn/own';
import { finishedRecord, keepFinished, keptGame, played, takeBackTo, type Player } from '../../results/finished';
import { lessonsOf, ownBotOptions, setOwnBot, type OwnOptions } from '../../results/ownBot';
import { IconButton } from '../../ui/Buttons';
import { familyProblemText } from '../../ui/familyText';
import { GameBoardLayout } from '../../ui/GameBoardLayout';
import { GameChoices } from '../../ui/GameChoices';
import { t } from '../../ui/i18n';
import { haptic } from '../../ui/haptics';
import { GuideSheet, OptionsMenu, Section, SoundRows } from '../../ui/OptionsSheet';
import { randomId } from '../../ui/prefs';
import { colors } from '../../ui/theme';
import { useForeground, useLookBack } from '../../ui/useLookBack';
import { useAppChoices } from '../../ui/usePrefs';
import type { GameScreenProps } from '../types';
import type { Opponent, Saved, SeatedGame, SeatedState } from './types';
import { useSeatedSounds } from './useSeatedSounds';

/** How long the bot seems to think, so its move doesn't land at the same moment as the player's. */
const BOT_DELAY_MS = 500;

interface Session<C extends string, G> {
  saved: Saved<C>;
  game: G;
  replyDelay?: number;
}

const reportOnline = (e: unknown, where: string) => reporter.captureError(e, 'error', where);

/** The slowest the player's own bot seems to think, whatever the player's own pace. */
const MAX_OWN_DELAY = 6000;

const botsTurn = <C extends string>({ saved, game }: Session<C, SeatedState<C>>) =>
  saved.opponent === 'bot' && !game.result && game.toPlay !== saved.you;

export function SeatedScreen<C extends string, T, G extends SeatedState<C>, Row extends SeatedRow<C>>({
  game: def,
  Emblem,
  account,
  connection,
  hasBackend,
  identity,
  launch,
  onLaunched,
  covered,
  settings,
  onGames,
  onStats,
  onOnline,
  onProfile,
}: GameScreenProps & { game: SeatedGame<C, T, G, Row> }) {
  const { id, rules, words, colors: sides } = def;
  const other = (c: C): C => (c === sides[0] ? sides[1] : sides[0]);

  const choices = useAppChoices();
  const learn = def.learn;
  /** The switch for the player's own bot, and the bot learned from their games, kept until a game is kept. */
  const [ownOpts, setOwnOpts] = useState<OwnOptions | null>(() => (learn ? ownBotOptions(id) : null));
  const ownOn = ownOpts !== null;
  const ownModelRef = useRef<OwnModel | null>(null);
  const ownCountRef = useRef<{ decisions: number; games: number; total: number } | null>(null);
  const ownCount = useCallback(() => {
    if (!learn) return { decisions: 0, games: 0, total: 0 };
    ownCountRef.current ??= countLearned(learn, lessonsOf(id, rules.version));
    return ownCountRef.current;
  }, [learn, id, rules.version]);
  const ownModel = useCallback(() => {
    if (!learn) return null;
    ownModelRef.current ??= learnFrom(learn, lessonsOf(id, rules.version));
    return ownModelRef.current;
  }, [learn, id, rules.version]);
  const [session, setSession] = useState<Session<C, G> | null>(def.load);
  /** A finished game opened from Stats, shown read-only in place of the game on this phone. */
  const [review, setReview] = useState<Session<C, G> | null>(null);
  /** The card a player's picture opened. */
  const [cardOpen, setCardOpen] = useState<CardOf | null>(null);
  /** New game: the ways to play lie over the game on the board. */
  const [choosing, setChoosing] = useState(false);
  const [sheet, setSheet] = useState<'options' | 'settings' | 'rules' | null>(null);
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Reserve the header, controls and a player card and legible result at each end, even before anyone wins.
  const compact = height < 800 && fontScale > 1.3;
  const endHeight = compact ? 72 + Math.max(48, 24 * fontScale) : Math.max(52, 12 + 36 * fontScale) + 36 * fontScale;
  const room = height - insets.top - insets.bottom - 48 - 68 - 2 * endHeight;
  const boardWidth = Math.max(0, def.boardWidth(width, height, room));

  const me = identity.me;
  /** Who the phone's player is, for the record of a game that ends. */
  const playerRef = useRef<Player>({});
  playerRef.current = { ...identity.identity, player: me?.id, account: account?.id };
  const { family, familyState } = identity;
  const api = useMemo(() => (connection && account ? def.api(connection) : null), [def, connection, account]);
  const [onlineId, setOnlineId] = useState<string | null>(null);
  const { match, problem: matchProblem, send } = useMatch(api, onlineId, me?.id, def.matchRules, reportOnline);
  // A notification can name a game the player doesn't sit in, an invitation say: it waits for them in the Games screen's inbox.
  useEffect(() => {
    if (!onlineId || !match || match.seat || !me) return;
    setOnlineId(null);
    onGames();
  }, [onlineId, match, me, onGames]);
  /** With no game on the board, or after New game, the ways to play lie over it. */
  const choicesOn = choosing || (!onlineId && !review && !session);
  const menuOpen = sheet === 'options';
  const load = identity.onlineGames?.loadOf(def.online);
  const nameOf = (x: string | null) => familyState?.nameOf(x);

  /** Keeps the game on this phone once it ends, or is left unfinished for a new one. */
  const keep = (saved: Saved<C>, game: G) => {
    ownModelRef.current = null;
    ownCountRef.current = null;
    keepFinished(
      finishedRecord({
        game: id,
        rules: rules.version,
        colors: sides,
        saved,
        result: game.result ?? null,
        final: rules.toText(game),
        you: playerRef.current,
      }),
    );
  };
  /** The game on this phone after a move, keeping its record when that move ended it. */
  const update = (prev: Session<C, G>, game: G) => {
    const next = { saved: played(prev.saved, game.moves), game, replyDelay: def.botDelay?.(game, prev.game) };
    def.save(next.saved);
    if (!prev.game.result && game.result) keep(next.saved, game);
    setSession(next);
  };
  // The bot's move lands after a delay, through the screen as it is by then.
  const latestUpdate = useRef(update);
  latestUpdate.current = update;

  const openOnline = useCallback((x: string) => {
    setSheet(null);
    setOnlineId(x);
    setChoosing(false);
  }, []);

  useEffect(() => {
    if (!launch) return;
    if (launch.to === 'game' || launch.to === 'resume') {
      setOnlineId(null);
      setReview(null);
      setChoosing(false);
    } else if (launch.to === 'match' && api) {
      setReview(null);
      openOnline(launch.id);
    } else if (launch.to === 'review') {
      const saved = keptGame(id, launch.id) as Saved<C> | null;
      try {
        if (saved) {
          setReview({ saved, game: rules.replay(saved.moves as never[]) });
          setOnlineId(null);
          setChoosing(false);
        }
      } catch {
        // A record that no longer replays stays in Stats, unopened.
      }
    }
    onLaunched();
  }, [launch, onLaunched, api, openOnline, id, rules]);

  // While the ways to play show, Play online's count follows every change to the family's games.
  const lobbyShown = choicesOn && !covered;
  useEffect(() => {
    if (!api || !family || !lobbyShown) return;
    return api.watchLobby(() => void family.refresh());
  }, [api, family, lobbyShown]);

  // The server tells no one of a turn in a game the player has on screen.
  const shown = onlineId && !choosing && !covered ? onlineId : null;
  usePresence(family, shown);

  useEffect(() => {
    if (onlineId || review || !session || choosing || !botsTurn(session)) return;
    const own = learn && ownOn && session.saved.model === 'own' ? ownModel() : null;
    const wait = session.replyDelay ?? def.botDelay?.(session.game) ?? BOT_DELAY_MS;
    const delay = own?.thinkMs && ownOpts?.paced ? Math.min(MAX_OWN_DELAY, Math.max(wait, own.thinkMs)) : wait;
    const timer = setTimeout(() => {
      const seed = session.saved.seed + session.game.moves.length;
      const turn =
        own && learn
          ? ownTurn(learn, own, session.game, seed, !!session.saved.steady)
          : def.bot(session.game, seed, session.saved.level ?? def.levels?.start ?? 1);
      const r = rules.play(session.game, turn);
      if (r.ok) latestUpdate.current(session, r.state);
    }, delay);
    return () => clearTimeout(timer);
  }, [session, choosing, onlineId, review, def, rules, ownOn, ownOpts?.paced, learn, ownModel]);

  const start = (opponent: Opponent, you: C, level?: number) => {
    if (session && !session.game.result && session.game.moves.length > 0) keep(session.saved, session.game);
    setOnlineId(null);
    setReview(null);
    const own = opponent === 'bot' && ownOn && !!learn;
    const saved: Saved<C> = {
      id: randomId(),
      opponent,
      you,
      seed: Math.floor(Math.random() * 2 ** 31),
      moves: [],
      ...(opponent === 'bot' && !own && def.levels && level !== undefined ? { level } : {}),
      ...(own
        ? {
            model: 'own' as const,
            ...(ownOpts?.steady ? { steady: true as const } : {}),
            paced: !!ownOpts?.paced,
            learned: { decisions: ownCount().decisions, games: ownCount().games, available: ownCount().total },
          }
        : {}),
    };
    def.save(saved);
    setSession({ saved, game: rules.newGame() });
    setChoosing(false);
  };

  /** Switches the player's own bot; off removes it, and a game going on goes on with the regular bot. */
  const switchOwn = (on: boolean) => {
    const next = on ? (ownOpts ?? { steady: false, paced: false }) : null;
    setOwnBot(id, on, next ?? undefined);
    setOwnOpts(next);
    ownModelRef.current = null;
    if (!on && session?.saved.model) {
      const saved = { ...session.saved };
      delete saved.model;
      delete saved.steady;
      delete saved.paced;
      delete saved.learned;
      def.save(saved);
      setSession({ ...session, saved });
    }
  };
  /** The choices that go with the own bot; they apply to the games started after. */
  const changeOwn = (options: OwnOptions) => {
    setOwnBot(id, true, options);
    setOwnOpts(options);
  };
  // With no game going, the board shows where the game starts, behind the ways to play.
  const startPosition = useMemo(() => rules.newGame(), [rules]);
  /** Takes back the player's last move against the bot, with the bot's answer; face to face, the last move. */
  const takeBack = () => {
    if (!session) return;
    const moves = session.saved.moves as never[];
    const k = takeBackTo(moves, (n) => rules.replay(moves.slice(0, n)).toPlay, session.saved.opponent === 'bot' ? session.saved.you : null);
    if (k === null) return;
    update({ ...session, saved: { ...session.saved, tookBack: true as const } }, rules.replay(moves.slice(0, k)));
  };
  const undo =
    !onlineId && !review && !!session && !session.game.result
      ? {
          enabled: session.saved.moves.length > (session.saved.opponent === 'bot' && startPosition.toPlay !== session.saved.you ? 1 : 0),
          run: takeBack,
        }
      : null;
  const latest = onlineId ? match?.game : review ? review.game : (session?.game ?? startPosition);
  const visible = useForeground() && !covered && !choicesOn && !sheet && !cardOpen;
  const last = match?.game.moves.at(-1);
  const theirs = !!match?.seat && !!last && last.color !== match.seat && last.kind !== 'resign';
  const look = useLookBack(
    review ? `review:${review.saved.id}` : (match?.row.id ?? null),
    latest && (review || onlineId) ? latest.moves.length : 0,
    theirs,
    visible,
  );
  const local = review ?? session;
  const facing = !onlineId && !review && session?.saved.opponent === 'human';
  const yourSide: C = onlineId ? (match?.seat ?? sides[0]) : local?.saved.opponent === 'bot' ? local.saved.you : sides[0];
  const { playSounds, still, entry, resultLight, tallyLight } = useSeatedSounds(
    def,
    onlineId ?? session?.saved.id,
    review ? undefined : latest,
    facing ? null : yourSide,
    match,
    look,
    visible,
  );
  // An earlier position, looked back at: the moves up to it replayed.
  const game = useMemo(
    () => (latest && look.n !== null ? rules.replay(latest.moves.slice(0, look.n) as never[]) : latest),
    [latest, look.n, rules],
  );
  const canAct =
    choicesOn || menuOpen || review || look.n !== null
      ? false
      : onlineId
        ? !!match && match.row.status === 'playing' && match.row.to_play === match.seat && match.game.moves.length === match.row.move_count
        : !!session && !session.game.result && !botsTurn(session);

  /** Plays a turn the player entered: sent to the server online, kept on the phone otherwise. */
  const commit = (turn: T, partial?: T) => {
    if (!game) return false;
    const r = rules.play(game, turn);
    if (!r.ok) return false;
    void haptic('light');
    entry.current = { started: partial };
    if (onlineId) {
      if (match && api) void send(r.state, (n) => api.play(match.row.id, n, turn)).catch(() => {});
    } else if (session) update(session, r.state);
    return true;
  };

  const move = game?.moves.at(-1);
  const notation = move && !look.replaying ? words.notation(move) : null;
  const view = def.useBoard({
    game: game ?? null,
    canAct,
    looking: !!onlineId && look.n !== null,
    onLatest: look.toLatest,
    commit,
    playSounds,
    still,
    you: yourSide,
    facing,
    turnKey: look.n !== null ? 'history' : `${onlineId ?? session?.saved.id ?? ''}:${game?.moves.length ?? -1}`,
  });

  // A bot game saved before levels played at the game's start level; setup otherwise opens on the easiest.
  const legacyBot = session?.saved.opponent === 'bot' && !session.saved.model;
  const unfinished = session && !session.game.result && session.game.moves.length > 0 ? session : null;
  const note = (g: G, players: Parameters<NonNullable<typeof words.note>>[1]) => words.note?.(g, players) ?? null;
  // The cards show whose turn it is; the line says only what they can't: the result, a wait to join, a problem, what to do.
  const notice = onlineId
    ? matchProblem === 'newer'
      ? t('This game was started with a newer version of the app. Update the app to play it.')
      : matchProblem === 'failed'
        ? familyProblemText('offline')
        : !match
          ? t('Loading game…')
          : match.row.status !== 'playing'
            ? words.status(match, nameOf)
            : (note(match.game, { mode: 'online', match, nameOf }) ?? (canAct ? view.hint : null))
    : review
      ? review.game.result
        ? words.result(review.saved, review.game, review.game.result)
        : t('Game over')
      : !session
        ? null
        : session.game.result
          ? words.result(session.saved, session.game, session.game.result)
          : (note(session.game, { mode: session.saved.opponent, you: session.saved.you }) ?? (canAct ? view.hint : null));

  useGameReport(id, {
    mode: onlineId ? 'online' : (session?.saved.opponent ?? null),
    online_game: onlineId,
    you: onlineId ? (match?.seat ?? null) : (session?.saved.you ?? null),
    position: game ? rules.toText(game) : null,
    moves: game?.moves ?? [],
    status: notice,
  });
  const playing = onlineId ? match?.row.status === 'playing' : !review && !!session && !session.game.result;
  const player = (c: C): { name: string; avatar: string | null } => {
    if (onlineId) {
      const x = match ? match.row[c] : null;
      const member = familyState?.playerOf(x);
      return { name: member?.name ?? t('Opponent'), avatar: member?.avatar ?? null };
    }
    if (local?.saved.opponent === 'human') return { name: words.player(c), avatar: null };
    if (c !== yourSide) return { name: local?.saved.model === 'own' ? t('Your own bot') : t('Bot'), avatar: null };
    return { name: identity.identity.name ?? t('Player'), avatar: identity.identity.avatar ?? null };
  };
  /** The card a player's picture opens: online and against the bot, not face to face nor under review. */
  const cardFor = (c: C): CardOf | null => {
    const you: CardOf = { kind: 'you', name: identity.identity.name ?? t('Player'), avatar: identity.identity.avatar ?? null };
    if (review || choicesOn) return null;
    if (onlineId) {
      if (!match) return null;
      if (c === match.seat) return you;
      const x = match.row[c];
      const member = familyState?.playerOf(x);
      return x && member ? { kind: 'member', id: x, name: member.name, avatar: member.avatar ?? null } : null;
    }
    if (session?.saved.opponent !== 'bot') return null;
    return c === session.saved.you ? you : { kind: 'bot' };
  };
  const card = (c: C) => {
    if (!game) return null;
    const active = !!playing && game.toPlay === c;
    const opens = cardFor(c);
    return view.card({
      color: c,
      ...player(c),
      onPress: opens ? () => setCardOpen(opens) : undefined,
      active,
      thinking: active && c !== yourSide && !facing,
    });
  };
  const optionsButton = (testID: string) => (
    <IconButton label={t('Options')} icon="menu" testID={testID} size={44} quiet onPress={() => setSheet('options')} />
  );
  const onlineResign = match && match.seat && match.row.status === 'playing' ? match : null;
  const over = onlineId ? !!match?.row.result && !matchProblem : !!local?.game.result;

  const winner = latest?.result?.winner;
  const shortResult =
    compact && over && latest?.result
      ? winner == null
        ? t('A draw')
        : onlineId || local?.saved.opponent === 'human'
          ? t('{name} wins', { name: words.player(winner) })
          : winner === yourSide
            ? t('You win!')
            : t('Bot wins')
      : null;

  const onlineChoice = api
    ? { yourMove: load?.yourMove ?? 0, invitations: load?.invitations ?? 0, onOpen: () => onOnline?.() }
    : hasBackend
      ? { yourMove: 0, invitations: 0, onOpen: () => onOnline?.() }
      : undefined;

  const summary = (s: Session<C, G>) =>
    [
      s.saved.opponent === 'bot' ? (s.saved.model === 'own' ? t('Your own bot') : t('Bot')) : t('Face to face'),
      s.game.moves.length > 0 ? t('Move {n}', { n: words.moveNumber?.(s.game) ?? s.game.moves.length }) : null,
    ]
      .filter(Boolean)
      .join(' · ');
  const resignWarning = ({ saved, game: g }: Session<C, G>) =>
    g.result ? null : saved.opponent === 'bot' ? t('Resign? You will lose this game.') : words.resign(g.toPlay);

  // ☰ during a game lays its menu over the board, where the ways to play lie.
  const optionsMenu = (
    <OptionsMenu
      over
      finished={over}
      onClose={() => setSheet(null)}
      onOnline={onlineChoice?.onOpen}
      summary={onlineId ? (match ? nameOf(match.row[other(match.seat ?? sides[0])]) : undefined) : session ? summary(session) : undefined}
      onSetup={() => {
        setSheet(null);
        setChoosing(true);
      }}
      resignWarning={onlineId ? (onlineResign ? t('Resign? You will lose this game.') : null) : session ? resignWarning(session) : null}
      onResign={() => {
        setSheet(null);
        if (onlineId) {
          if (onlineResign && api) void send(null, (n) => api.resign(onlineResign.row.id, n)).catch(() => {});
          return;
        }
        if (!session) return;
        const loser = session.saved.opponent === 'bot' ? session.saved.you : session.game.toPlay;
        update(session, rules.resign(session.game, loser));
      }}
      choices={choices}
      onSettings={() => setSheet('settings')}
      onRules={() => setSheet('rules')}
    />
  );

  const { RulesSheet } = def;
  const source = { account, connection, me: me?.id ?? null, members: [] };
  return (
    <SafeAreaView style={styles.screen}>
      {(onlineId || game) && (
        <GameBoardLayout
          id={id}
          facing={!!facing}
          compact={compact}
          shortResult={shortResult}
          resultLight={resultLight}
          tallyLight={tallyLight}
          topTurn={!!facing && game?.toPlay !== yourSide}
          top={card(other(yourSide))}
          bottom={card(yourSide)}
          lastMove={
            move && notation
              ? {
                  top: move.color !== yourSide,
                  text: notation,
                  replay: match && look.n === null ? look.replay : undefined,
                }
              : null
          }
          options={review ? null : optionsButton(`${id}-options`)}
          farOptions={optionsButton(`${id}-options-${sides[1]}`)}
          onGames={onGames}
          onBack={menuOpen ? () => setSheet(null) : choosing ? () => setChoosing(false) : onGames}
          title={words.title()}
          goal={words.goal()}
          Emblem={Emblem}
          links={{
            onRules: () => setSheet('rules'),
            onStats,
            onSettings: () => setSheet('settings'),
          }}
          choices={
            menuOpen ? (
              optionsMenu
            ) : choicesOn ? (
              <GameChoices
                game={id}
                sides={[
                  { value: sides[0], label: words.side(sides[0]) },
                  { value: sides[1], label: words.side(sides[1]) },
                ]}
                firstHint={words.firstHint()}
                you={yourSide}
                onStart={start}
                levels={def.levels && { count: def.levels.count, value: session?.saved.level ?? (legacyBot ? def.levels.start : 1) }}
                replacing={!!unfinished}
                own={
                  learn && {
                    on: ownOn,
                    onChange: switchOwn,
                    options: ownOpts ?? { steady: false, paced: false },
                    onOptions: changeOwn,
                    count: ownCount,
                  }
                }
                onKeepPlaying={choosing && !over ? () => setChoosing(false) : undefined}
                onAgain={
                  choosing && over && !onlineId && !review && session
                    ? () => start(session.saved.opponent, session.saved.you, session.saved.level ?? def.levels?.start)
                    : undefined
                }
                online={onlineChoice}
              />
            ) : undefined
          }
          notice={choicesOn ? null : notice}
          finished={over}
          onNewGame={over && !review ? () => setChoosing(true) : undefined}
          loading={!!onlineId && !match && !matchProblem}
          family={onlineId ? familyState : null}
          opponent={match ? match.row[other(match.seat ?? sides[0])] : null}
          undo={choicesOn ? null : undo}
          lookBack={
            review
              ? {
                  look,
                  onDone: () => {
                    setReview(null);
                    onStats?.();
                  },
                }
              : onlineId && match
                ? { look }
                : null
          }
        >
          {game && view.board(boardWidth)}
        </GameBoardLayout>
      )}

      <GuideSheet choices={choices} app={settings} visible={sheet === 'settings'} onClose={() => setSheet(null)}>
        {view.settings}
        <Section icon="options-outline" title={t('Board and sound')}>
          <SoundRows choices={choices} />
        </Section>
      </GuideSheet>
      <PlayerSheet
        card={cardOpen}
        game={words.title()}
        me={me?.id ?? null}
        loadStats={() => def.stats(source)}
        loadFamily={() => def.family(source)}
        onClose={() => setCardOpen(null)}
        onStats={onStats}
        onProfile={onProfile}
      />
      <RulesSheet visible={sheet === 'rules'} onClose={() => setSheet(null)} />
      {view.sheet}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
});
