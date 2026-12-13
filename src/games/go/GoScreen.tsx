import Ionicons from '@expo/vector-icons/Ionicons';

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Animated, BackHandler, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formedTerritory, territoryRegions } from '../../go/count';
import { Color, EMPTY, GameState, pointName } from '../../go/rules';
import { Action, Opponent, reduce, Settings, startSession, botHandicap, botLevel, botNetOf, levelFor } from '../../go/session';
import { botRating, rankName, withLevel } from '../../go/rating';
import type { GameScreenProps } from '../types';
import { reporter, setReportContext } from '../../report/install';
import { isNewer, onlineGameOf, replayFinished } from '../../go/finished';
import { GoChoices } from './GoChoices';
import type { HubOnline, HubProps } from './hub/types';
import { useGameRecord } from './useGameRecord';
import { useMoveInput } from './useMoveInput';
import { usePlayer } from './usePlayer';
import { opponentIn, seatedIn, useOnlineMatch, watchLobby } from './onlineMatch';
import { goApi } from './online/goApi';
import { useLobby } from './online/useLobby';
import { points, rankNote } from './copy';
import { language as currentLanguage, t } from '../../ui/i18n';
import { resultCue } from './cues';
import { BOARD_EDGE, GoBoard } from './GoBoard';
import { Button, IconButton } from '../../ui/Buttons';
import { MenuFooter, TextLink } from '../../ui/Menu';
import { HelpSheet } from './HelpSheet';
import { LastMove } from '../../ui/LastMove';
import { useForeground } from '../../ui/useLookBack';
import { useReduceMotion } from '../../ui/motion';
import { GuideSheet, OptionsMenu } from '../../ui/OptionsSheet';
import { GoSettings } from './GoSettings';
import { hasGoProfile, isStartPending, loadGame, loadOnlineGame, saveOnlineGame, takeStartPending } from './prefs';
import { usePrefs } from './usePrefs';
import { usePassWarning, useSessionWork } from './slices';
import { FacingButtons, GameControls, useTapGuard } from './GameControls';
import { useGuide } from './useGuide';
import { useNetHints } from './useNetHints';
import { useScoreEstimate } from './useScoreEstimate';
import { PlayerCard } from './PlayerCard';
import { BotSheet } from './BotSheet';
import { MemberSheet } from './MemberSheet';
import { humanStyleAt } from '../../go/human';
import { TextBand } from './TextBand';
import { gameSummary, passedText } from './gameText';
import { opponentStatus } from './onlineText';
import { useShownGame } from './shownGame';
import { useScoreCount } from './ScoreCount';
import { colors, fonts, radius, territoryTint } from '../../ui/theme';
import { play } from '../../ui/sound';
import { haptic } from '../../ui/haptics';
import { BoardNote, useGameCues } from './useGameCues';
import { humanNetAvailable, netAvailable } from '../../../modules/go-net';

export function GoScreen({
  account,
  connection: shellConnection,
  identity,
  launch,
  covered,
  onLaunched,
  settings: shellSettings,
  onGames,
  onStats,
  onOnline,
  onProfile,
}: GameScreenProps) {
  const accountId = account?.id;
  const connection = useMemo(() => (shellConnection ? goApi(shellConnection) : null), [shellConnection]);
  const [session, rawDispatch] = useReducer(reduce, undefined, () => loadGame() ?? startSession());
  // The board shows a redo differently from a new move, so it is told which the latest change was.
  const lastAction = useRef<Action['type'] | null>(null);
  const dispatch = useCallback((a: Action) => {
    reporter.breadcrumb(describeAction(a));
    lastAction.current = a.type;
    rawDispatch(a);
  }, []);
  const [showGuide, setShowGuide] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showBot, setShowBot] = useState(false);
  const [shownPlayer, setShownPlayer] = useState<Color | null>(null);
  // Until a game has been started or restored, the choices have no game under them to go back to.
  const [boardInUse, setBoardInUse] = useState(() => session.game.moves.length > 0 || !!loadOnlineGame(accountId));
  // What lies over the board: the ways to play or a game's setup with no game going, or ☰'s menu during one.
  const [panel, setPanel] = useState<'home' | Opponent | 'menu' | null>(() => (boardInUse ? null : 'home'));
  // An online game opened from outside Go, waiting for the player to give up the unfinished game on this phone.
  const [replacing, setReplacing] = useState<string | null>(null);
  const choosing = panel !== null && panel !== 'menu';
  const onBoard = !choosing;
  const visible = useForeground() && !covered && !panel && !showGuide && !showRules && !shownPlayer;
  // The online game on screen, or null for the game on this phone.
  const [onlineId, setOnlineId] = useState(() => loadOnlineGame(accountId));
  useEffect(() => saveOnlineGame(accountId, onlineId), [accountId, onlineId]);
  // A finished game from the profile's list shown for review, which takes the place of any other game on screen.
  const [reviewId, setReviewId] = useState<string | null>(null);
  // An online game belongs to the account that opened it.
  const [onlineAccount, setOnlineAccount] = useState(accountId);
  if (onlineAccount !== accountId) {
    setOnlineAccount(accountId);
    setOnlineId(null);
  }
  const prefs = usePrefs();
  const {
    teaching,
    confirmMoves,
    countSteps,
    showLiberties,
    showGroups,
    starPoints,
    showTerritory,
    scoreEstimate,
    likelyAreas,
    showRanks,
  } = prefs;
  const { me } = identity;
  const { lobby, lobbyState } = useLobby(identity.family, identity.onlineGames, connection);
  const { profile, setProfile, restartRating, kept, setKept } = usePlayer({
    account,
    connection: shellConnection,
    identity,
    startChoices: prefs.startFor,
  });
  const ranks = showRanks;
  const { width } = useWindowDimensions();
  const reduceMotion = useReduceMotion();

  const online = useOnlineMatch(connection, onlineId, me?.id ?? null, {
    profile,
    onRated: setProfile,
    onKept: setKept,
    ratingOf: (id) => lobbyState?.ratingOf(id) ?? null,
  });
  /** Another game with the same settings, apart from `changes`. */
  const restart = (changes: Partial<Settings> = {}) => dispatch({ type: 'configure', changes });
  const toBoard = () => setPanel(null);
  const openOnline = (id: string | null) => {
    if (!id) return;
    // One game at a time: the lobby asked before giving up the game on this phone.
    if (unfinished) restart();
    setReviewId(null);
    setOnlineId(id);
    setBoardInUse(true);
    toBoard();
  };
  const openReview = (id: string) => {
    const record = kept.find((k) => k.game.id === id)?.game;
    if (!record || isNewer(record) || !replayFinished(record).ok) return;
    setReviewId(id);
    setBoardInUse(true);
    toBoard();
  };
  const openReviewRef = useRef(openReview);
  openReviewRef.current = openReview;
  const reviewing = kept.find((k) => k.game.id === reviewId)?.game;
  // The game on screen: the one under review, else the online game when one is open, otherwise the one on this phone.
  const shown = useShownGame({
    session,
    dispatch,
    lastAction: lastAction.current,
    online,
    lobby,
    lobbyState,
    profile,
    me,
    onNewGame: () => restart(),
    onOpened: openOnline,
    onCancelled: () => {
      setOnlineId(null);
      setPanel('home');
    },
    review:
      reviewing && !isNewer(reviewing)
        ? {
            record: reviewing,
            onDone: () => {
              setReviewId(null);
              if (!unfinished) setPanel('home');
              onStats?.();
            },
          }
        : null,
    onScreen: visible,
  });
  const { game, viewer, facing, canPlay, thinking, nameOf } = shown;
  const { settings } = session;
  const shownKey = shown.key;
  const ai = shown.bot;
  // The bot of the game on this phone; a finished game opened for review may have been against another level.
  const botHere = !!ai && !onlineId && !reviewId;
  // While an online game loads, the board is a placeholder, not the game: nothing to estimate yet.
  const projection = useScoreEstimate(game, (scoreEstimate || likelyAreas) && shown.loaded, shown.estimateKey, thinking);
  // The player holding the phone is at the bottom, their opponent at the top; face to face, Black sits at the bottom.
  const bottom: Color = viewer ?? 'black';
  const top: Color = bottom === 'black' ? 'white' : 'black';

  // Face to face: two people sit across the phone from each other, so White's card and texts sit at
  // the top, upside down, and each player's status and Guide advice appear at their own end.
  // A game someone would lose by starting another.
  const unfinished = session.game.phase !== 'over' && session.game.moves.length > 0;
  // Continue's game: the online one while it is open, otherwise the one on this phone.
  const onlineGame = online?.ready?.state.game;
  const them = online?.ready && me ? opponentIn(online.ready.row, me.id) : null;
  // The other player by their animal and name, once someone has joined.
  const against = (them && [lobbyState?.avatarOf(them), lobbyState?.nameOf(them)].filter(Boolean).join(' ')) || undefined;
  const current = onlineId
    ? onlineGame && onlineGame.phase !== 'over'
      ? { size: onlineGame.size, opponent: null, moves: onlineGame.moves.length, against }
      : null
    : unfinished
      ? { size: session.game.size, opponent: settings.opponent, moves: session.game.moves.length }
      : null;

  // The screen never scrolls. The board comes first: it takes nearly the full width as long as the
  // text beside it (one band below, or one at each end face to face) keeps room for a message.
  const [boardArea, setBoardArea] = useState(0);
  const maxBoardWidth = width - 2 * BOARD_GUTTER;
  // Against the bot or online, both cards sit in the same area as the board: theirs above it, yours below.
  const [theirCardHeight, setTheirCardHeight] = useState(0);
  const [yourCardHeight, setYourCardHeight] = useState(0);
  const besideBoard = facing ? 2 * (FACING_GAP + TEXT_MIN) : 4 * FACING_GAP + theirCardHeight + yourCardHeight + TEXT_MIN;
  // Without the Coach's advice there is nothing to make room for, so the cards and board sit in the middle while
  // the game is played; once it stops, the board moves up to leave the marking, count and result their room.
  // The Coach reads the game with the bot's network, so its ideas stay out of games between family members.
  const hint = teaching && netAvailable && !onlineId && !reviewId;
  // The Coach on during the player's turn makes the game on this phone unrated, even if switched off later.
  const { coached, tookBack, ratedFrom, takeBack } = useGameRecord(
    session,
    accountId,
    profile,
    setProfile,
    setKept,
    hint && canPlay && game.phase === 'playing',
  );
  const centered = !facing && !hint && game.phase === 'playing';
  const boardWidth = Math.max(0, Math.min(maxBoardWidth, boardArea - BOARD_EDGE - besideBoard));
  const needsConfirm = confirmMoves;

  // A game named from outside the app, by a link or a notification, waits for the lobby to know the player.
  const [outsideGame, setOutsideGame] = useState<string | null>(null);
  useEffect(() => {
    if (!launch) return;
    if (launch.to === 'match') setOutsideGame(launch.id);
    if (launch.to === 'resume') {
      setReviewId(null);
      setPanel(null);
    }
    if (launch.to === 'review') openReviewRef.current(launch.id);
    onLaunched();
  }, [launch, onLaunched]);
  const openOutsideGame = useRef<(id: string) => void>(() => {});
  openOutsideGame.current = (id) => {
    setPanel((p) => (p === 'menu' ? null : p));
    setShowGuide(false);
    setShowRules(false);
    setShowBot(false);
    setShownPlayer(null);
    if (id === onlineId && !reviewId && onBoard) return;
    const row = lobbyState?.games.find((g) => g.id === id);
    // A game the player doesn't sit in, an invitation say, waits for them in the Games screen's inbox.
    if (!row || !seatedIn(row, me?.id)) return onGames();
    // One game at a time: opening an online game gives up an unfinished one on this phone, so it asks first.
    if (current?.opponent) setReplacing(id);
    else openOnline(id);
  };
  useEffect(() => {
    if (!outsideGame || !me) return;
    setOutsideGame(null);
    openOutsideGame.current(outsideGame);
  }, [outsideGame, me]);

  const { botStuck } = useSessionWork(session, dispatch, !!onlineId || !!reviewId);

  const { preview, onTap } = useMoveInput({ shown, needsConfirm });

  const countAnimated = countSteps && !reduceMotion;
  // Counting step by step, the count reveals the score; otherwise marking shows it as groups are toggled.
  const count = useScoreCount({
    game,
    animate: countAnimated,
    preview: !countSteps,
    onEnd: () => {
      const end = resultCue(game, viewer);
      play(end.sounds[0].name);
      if (end.haptic) void haptic(end.haptic);
    },
    gameKey: shownKey,
  });
  const guard = useTapGuard(game.phase, !!count.stepper);
  // Once the count has named the dead stones, they come off the board, flying to their captor's card.
  const boardGame = useMemo(
    () =>
      count.takenOff && game.dead.size
        ? { ...game, board: game.board.map((v, p) => (game.dead.has(p) ? EMPTY : v)), dead: new Set<number>() }
        : game,
    [game, count.takenOff],
  );
  const territory = useMemo(
    () => (game.phase === 'scoring' ? territoryRegions(game) : game.phase === 'playing' && showTerritory ? formedTerritory(game) : null),
    [game, showTerritory],
  );

  // Captured stones fly to the captor's card. Under area scoring they don't change the score, so the card keeps no count.
  const cardStones = useRef<Partial<Record<Color, { x: number; y: number }>>>({});
  const captureTarget = useCallback((c: Color) => cardStones.current[c] ?? null, []);

  const guide = useGuide(game, teaching && !onlineId, showLiberties);
  const netHints = useNetHints(game, hint, canPlay);
  // The idea the player tapped in the Guide's advice, shown on the board until the next move.
  const [shownIdea, setShownIdea] = useState<{ game: GameState; point: number } | null>(null);
  const spotlight = shownIdea?.game === game ? shownIdea.point : null;
  const showIdea = (p: number) => {
    setShownIdea(spotlight === p ? null : { game, point: p });
    void haptic('tick');
  };
  const { shakeStyle, note } = useGameCues(game, {
    refusal: shown.refusal,
    gameKey: shownKey,
    viewer,
    hidden: !!onlineId && !visible,
    chimeForOpponent: shown.chimeForOpponent,
    deferResult: countAnimated,
    undone: shown.undone,
    arrival: visible ? shown.arrival : null,
    passedText: (c) => passedText(shown.who(c)),
    refusedText: shown.refusedText,
  });
  // During an online game the lobby keeps being watched: the other player's presence stays fresh and the family sees this
  // phone's, with the game on screen, so no notification comes for a move the player sees arrive.
  const gameOnScreen = reviewId ? null : onlineId;
  // With the ways to play over the board, the game is not on screen, though it is kept watched; Play online watches on its own.
  const watched = onBoard ? gameOnScreen : null;
  useEffect(
    () => (onlineId && lobby && connection ? watchLobby(lobby, connection, watched) : undefined),
    [onlineId, lobby, connection, watched],
  );
  const hubOnline: HubOnline | null =
    lobby && lobbyState
      ? {
          state: lobbyState,
          onRefresh: () => lobby.refresh(),
        }
      : null;

  /** The choices shown in Options, both in the sheet over a game and in the main menu. */
  const choices = prefs.choicesFor(game.size);

  const cardValue = (c: Color): { label?: string; value?: string } =>
    count.score ? { label: t('Score'), value: points(count.score.totals[c]) } : {};
  /** The rank beside a name against the bot, when ranks are shown. */
  const rankOf = (c: Color) =>
    ranks && ai && !(c === ai && settings.botModel === 'own')
      ? ` · ${rankName(c === ai ? botRating(botLevel(settings), game.size, botNetOf(settings)) : profile.rating)}`
      : '';

  const statusLine = count.status ?? shown.status(preview);
  // A refused move is explained by a note over the board that fades, so the message beside it leaves it out.
  const shownStatus = count.status ?? shown.status(preview, true);
  const { warned: passWarned, passOrWarn } = usePassWarning(game, canPlay, shownKey);
  // Against the bot, a move taken back leaves the game unrated: the first undo of a rated game says so and waits for a second.
  const [undoWarnedAt, setUndoWarnedAt] = useState<string | null>(null);
  const undoKey = `${shownKey}:${game.moves.length}`;
  const undoWarned = undoWarnedAt === undoKey;
  const undo = shown.controls.undo;
  const controls =
    undo && botHere && !coached && !tookBack && settings.botModel !== 'own'
      ? {
          ...shown.controls,
          undo: {
            ...undo,
            run: () => {
              if (!undoWarned) return setUndoWarnedAt(undoKey);
              setUndoWarnedAt(null);
              takeBack();
              undo.run();
            },
          },
        }
      : shown.controls;
  // Whose turn it is shows on the player cards; the status line is shown only when it says more than that.
  const plainTurn = game.phase === 'playing' && !count.stepper && shown.plainTurn(preview);
  const message =
    botStuck && !onlineId && !reviewId
      ? t('The bot can’t run on this phone.')
      : passWarned
        ? t('There’s still open space to claim. Tap Pass again to pass anyway.')
        : undoWarned
          ? t('Taking a move back means this game won’t count for your rating. Tap Undo again to take it back.')
          : plainTurn
            ? null
            : shownStatus;

  // Anything opened over an earlier position of an online game first returns to the latest move, and
  // opens once the stones have gone back, so the player sees the board return and no sheet ever sits
  // over a position that is not the game's.
  const latest = shown.lookingBack ? shown.controls.latest : undefined;
  const fromLatest = (fn: () => void) => () => {
    if (!latest) return fn();
    latest.run();
    setTimeout(fn, BACK_TO_LATEST_MS);
  };

  const report = shown.report;
  useEffect(() => {
    setReportContext(() => ({
      ...report,
      screen: {
        phase: game.phase,
        to_play: game.toPlay,
        captures: game.captures,
        move_count: game.moves.length,
        size: game.size,
        handicap: game.handicap,
        komi: game.komi,
        status: statusLine,
        players: { black: nameOf('black'), white: nameOf('white') },
      },
    }));
    // Feedback written elsewhere, such as on Kiban's Games screen, isn't about this game.
    return () => setReportContext(() => ({}));
  }, [game, nameOf, statusLine, report]);
  const shownMember = shownPlayer ? shown.memberOf(shownPlayer) : null;
  const ownCard = shownPlayer !== null && shownPlayer === viewer;
  const card = (c: Color) => (
    <PlayerCard
      key={c}
      color={c}
      name={nameOf(c) + rankOf(c)}
      avatar={shown.avatarOf(c)}
      // A finished game opened from the profile is only looked at: its cards open nothing.
      onAvatar={
        reviewId
          ? undefined
          : viewer === c
            ? fromLatest(() => setShownPlayer(c))
            : botHere && c === ai
              ? () => setShowBot(true)
              : shown.memberOf(c)
                ? fromLatest(() => setShownPlayer(c))
                : undefined
      }
      avatarLabel={viewer === c ? t('About you') : botHere && c === ai ? t('About the bot') : t('About {name}', { name: nameOf(c) })}
      active={game.phase === 'playing' && game.toPlay === c}
      thinking={game.phase === 'playing' && game.toPlay === c && shown.waiting}
      {...cardValue(c)}
      secondary={!count.score}
      swatch={count.score ? territoryTint(c) : undefined}
      estimate={
        scoreEstimate && projection
          ? { value: points(projection[c]), leading: projection[c] > projection[c === 'black' ? 'white' : 'black'] }
          : null
      }
      onStonePage={(at) => {
        cardStones.current[c] = at;
      }}
    />
  );
  const result = game.phase === 'over' && count.done ? shown.result : null;
  // The online game's record on this phone holds the rating it moved, so the rank's move survives reopening it.
  // Until the game is kept, a moment after it ends, the result says nothing of the rating.
  const onlineKept = onlineId ? kept.find(({ game: g }) => onlineGameOf(g) === onlineId)?.game : undefined;
  const onlineRecord = onlineKept && !isNewer(onlineKept) ? onlineKept : undefined;
  const onlineRating = onlineRecord?.meta.rating;
  const textBand = (end: Color | null) => (
    <TextBand
      end={end}
      top={top}
      bottom={bottom}
      game={game}
      canPlay={canPlay}
      message={message}
      warning={shown.warning}
      result={result}
      resultNote={
        botHere && coached
          ? { text: t('Played with the Coach: not rated') }
          : botHere && settings.botModel === 'own'
            ? { text: t('Played against your own bot: not rated') }
            : botHere && tookBack
              ? { text: t('Moves taken back: not rated') }
              : onlineRecord && !onlineRating
                ? { text: t('Older game: not rated') }
                : ranks && onlineRating
                  ? rankNote(onlineRating.after, onlineRating.before)
                  : ranks && ai
                    ? rankNote(profile.rating, botHere ? ratedFrom : null)
                    : null
      }
      count={count}
      nameOf={nameOf}
      advice={netHints.advice}
      legend={netHints.legend}
      spotlight={spotlight}
      onIdea={showIdea}
      onFixDead={shown.fixDead}
      still={reduceMotion}
      style={[styles.textBand, centered && styles.textBandCentered]}
    />
  );
  /** Face to face, each player's end: their card and their own buttons on one line. */
  const facingEnd = (c: Color) => (
    <View style={[styles.facingEnd, c === 'white' && styles.flipped]}>
      {card(c)}
      {game.phase === 'playing' && !count.stepper && (
        <FacingButtons
          color={c}
          toPlay={game.toPlay}
          controls={controls}
          guard={guard}
          passOrWarn={passOrWarn}
          onOptions={() => setPanel('menu')}
        />
      )}
    </View>
  );
  // Online, the other player's presence sits at the right of their card, or this phone's lost connection.
  const theirStatus = shown.reachable === null ? null : opponentStatus(shown.reachable, them, lobbyState);
  const last = game.moves.at(-1);
  const move = controls.replay && last && (
    <LastMove id="go" text={last.kind === 'play' ? pointName(game.size, last.point) : t('Pass')} replay={controls.replay} />
  );
  const opponentCard = (
    <View style={styles.topBarRow}>
      {card(top)}
      {last?.color === top && move}
      {theirStatus && (
        <View style={styles.connection} testID="online-connection" accessible accessibilityLabel={theirStatus.text ?? t('Connected')}>
          <Ionicons
            name={theirStatus.tone === 'offline' ? 'cloud-offline-outline' : 'cloud-done-outline'}
            size={20}
            color={theirStatus.tone === 'offline' ? colors.danger : theirStatus.tone === 'online' ? colors.online : colors.textMuted}
          />
          {theirStatus.text && (
            <Text style={[styles.connectionText, theirStatus.tone === 'offline' && styles.connectionLost]} numberOfLines={1}>
              {theirStatus.text}
            </Text>
          )}
        </View>
      )}
    </View>
  );
  const board = boardWidth > 0 && (
    <Animated.View style={[{ width: boardWidth }, styles.boardContainer, shakeStyle]}>
      <GoBoard
        game={boardGame}
        width={boardWidth}
        territory={count.regions ?? territory}
        projected={likelyAreas && projection ? projection.owner : null}
        counting={count.current}
        counted={count.points}
        areas={count.areas}
        coordinates={choices.coordinates.value}
        starPoints={starPoints}
        captureTarget={captureTarget}
        preview={preview}
        spotlight={spotlight}
        aimColor={canPlay ? game.toPlay : null}
        aimAtOnce={needsConfirm}
        showLiberties={guide.holdLiberties}
        groups={showGroups}
        note={guide.note}
        noteTo={facing ? BOTH_ENDS : null}
        ghosts={netHints.ghosts}
        outlines={netHints.outlines}
        liberties={guide.liberties}
        redone={shown.redone}
        language={currentLanguage()}
        onTap={onTap}
      />
      {/* An earlier position of an online game, only looked at: the board is dimmed so it never passes for now. */}
      {shown.lookingBack && <View pointerEvents="none" style={styles.lookingBack} testID="looking-back" />}
      {facing && !note?.warning ? (
        // A pass concerns both players across the table: each gets a copy on their half of the board.
        <>
          <BoardNote note={note} place="low" />
          <BoardNote note={note} place="high" flip />
        </>
      ) : (
        <BoardNote note={note} flip={facing && game.toPlay === 'white'} />
      )}
    </Animated.View>
  );

  /** What Go's choices over the board and its pages share. */
  const hub: HubProps = {
    current: current,
    currentSetup: settings,
    profile: profile,
    rank: ranks ? rankName(profile.rating) : null,
    confirmMoves: confirmMoves,
    botHandicap: (size, level, net) => botHandicap(profile.rating, size, level, net),
    botLevelFor: (size, net) => levelFor(profile.rating, size, net),
    botRank: (size, level, net) => rankName(botRating(level, size, net)),
    humanBot: humanNetAvailable,
    levelAsked: hasGoProfile() || isStartPending(),
    onLevel: (level) => {
      // The answer is the weakest claim on the rating, with no start date: an account's own rating outranks it.
      setProfile(level === profile.level ? profile : withLevel(profile, level));
      takeStartPending();
      prefs.startFor(level);
    },
    coach: teaching && netAvailable,
    netBot: netAvailable,
    onRestartRating: restartRating,
    online: hubOnline,
    onResume: boardInUse ? toBoard : undefined,
    onStartGame: (changes, extras) => {
      setReviewId(null);
      setOnlineId(null);
      setBoardInUse(true);
      toBoard();
      choices.confirmMoves.set(extras.confirmMoves);
      // The Coach helps a lot, so it comes on with the beginner game rather than with a level; Territory with it.
      if (extras.beginner) {
        choices.teaching.set(true);
        choices.showTerritory.set(true);
      }
      restart(changes);
    },
  };

  // Android's back steps out one layer at a time: ☰'s menu or a setup, the choices, then the game to the Games screen.
  const back = useRef(onGames);
  back.current =
    panel === 'menu'
      ? () => setPanel(null)
      : panel === 'ai' || panel === 'human'
        ? () => setPanel('home')
        : panel && boardInUse
          ? toBoard
          : onGames;
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      back.current();
      return true;
    });
    return () => listener.remove();
  }, []);

  // ☰ during a game, over the board in place of the ways to play.
  const overBoard = replacing ? (
    <View style={styles.replace} testID="lobby-replace-confirm">
      <Text style={styles.replaceText}>{t('Your current game will be lost.')}</Text>
      <View style={styles.replaceRow}>
        <Button label={t('Keep playing')} testID="lobby-keep" flex onPress={() => setReplacing(null)} />
        <Button
          label={t('Open game')}
          variant="primary"
          testID="lobby-discard"
          flex
          onPress={() => {
            setReplacing(null);
            openOnline(replacing);
          }}
        />
      </View>
    </View>
  ) : panel === 'menu' ? (
    <OptionsMenu
      over
      onClose={() => setPanel(null)}
      summary={gameSummary(shown.game.size, onlineId ? null : settings.opponent, shown.game.moves.length, reviewId ? undefined : against)}
      onSetup={(onlineId && !reviewId) || shown.newGame ? () => setPanel('home') : undefined}
      resignWarning={shown.resignWarning}
      onResign={() => {
        setPanel(null);
        shown.resign();
      }}
      choices={choices}
      onSettings={() => setShowGuide(true)}
      onRules={() => setShowRules(true)}
    />
  ) : panel ? (
    <GoChoices {...hub} view={panel} onView={setPanel} onOnline={() => onOnline?.()} />
  ) : null;

  return (
    <SafeAreaView style={styles.screen}>
      {overBoard ? (
        // Nothing is being played: the board is dimmed under Go's name and goal, with the ways to play over it.
        <View style={styles.content}>
          <View style={styles.menuRow}>
            <TextLink label={t('Games')} icon="arrow-back" testID="hub-games" onPress={onGames} />
          </View>
          <Text style={styles.title}>{t('Go')}</Text>
          {/* A setup needs the room more than the goal, which the ways to play already showed. */}
          {panel !== 'ai' && panel !== 'human' && (
            <Text style={styles.goal}>
              {t('Take turns placing stones to surround empty points. Whoever surrounds more of the board wins.')}
            </Text>
          )}
          <View style={styles.boardArea} testID="board-area" onLayout={(e) => setBoardArea(e.nativeEvent.layout.height)}>
            <View style={styles.dimBoard} pointerEvents="none">
              {board}
            </View>
            {/* A setup scrolls within itself, keeping Start at its foot; the shorter panels scroll here when they must. */}
            {panel === 'ai' || panel === 'human' ? (
              <View style={[StyleSheet.absoluteFill, styles.setupPanel]}>{overBoard}</View>
            ) : (
              <ScrollView
                style={StyleSheet.absoluteFill}
                contentContainerStyle={styles.panel}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {overBoard}
              </ScrollView>
            )}
          </View>
          {/* Over a game, Rules and Settings open over the game itself, as ☰'s menu closes. */}
          <MenuFooter
            onRules={() => {
              if (panel === 'menu') setPanel(null);
              setShowRules(true);
            }}
            onStats={onStats}
            onSettings={() => {
              if (panel === 'menu') setPanel(null);
              setShowGuide(true);
            }}
            testIDs={{ rules: 'hub-rules', stats: 'go-stats', settings: 'hub-options' }}
          />
        </View>
      ) : (
        <View style={[styles.content, facing && styles.contentFacing]}>
          {/* From the count on, each end's score table names the players and their scores, so it takes the cards' room.
              Stones taken off at the count still fly to where the card was. */}
          {facing && game.phase !== 'over' && facingEnd('white')}
          {!facing && (
            <View style={styles.menuRow}>
              <TextLink label={t('Games')} icon="arrow-back" testID="hub-games" onPress={fromLatest(onGames)} />
              <IconButton label={t('Options')} icon="menu" testID="options" size={44} quiet onPress={fromLatest(() => setPanel('menu'))} />
            </View>
          )}
          <View
            style={[styles.boardArea, centered && styles.boardAreaCentered]}
            testID="board-area"
            onLayout={(e) => setBoardArea(e.nativeEvent.layout.height)}
          >
            {facing ? (
              <>
                {textBand(top)}
                {board}
                {textBand(bottom)}
              </>
            ) : (
              <>
                {centered && <View style={styles.centerSpacer} />}
                <View
                  style={[styles.playerBay, styles.yourCard]}
                  testID="their-card"
                  onLayout={(e) => setTheirCardHeight(e.nativeEvent.layout.height)}
                >
                  {opponentCard}
                </View>
                {board}
                <View
                  style={[styles.playerBay, styles.yourCard]}
                  testID="your-card"
                  onLayout={(e) => setYourCardHeight(e.nativeEvent.layout.height)}
                >
                  {card(bottom)}
                  {last?.color === bottom && move}
                </View>
                {textBand(null)}
              </>
            )}
          </View>
          {facing && game.phase !== 'over' && facingEnd('black')}

          {(!facing || game.phase !== 'playing') && (
            <GameControls
              controls={controls}
              count={count}
              facing={facing}
              toMarking={shown.fixDead}
              guard={guard}
              passOrWarn={passOrWarn}
              onGuide={fromLatest(() => setShowGuide(true))}
              onOptions={fromLatest(() => setPanel('menu'))}
            />
          )}
        </View>
      )}

      <GuideSheet choices={choices} app={shellSettings} visible={showGuide} onClose={() => setShowGuide(false)}>
        <GoSettings choices={choices} quick={!choosing} online={!!onlineId && !reviewId} />
      </GuideSheet>
      <HelpSheet visible={showRules} onClose={() => setShowRules(false)} />
      <MemberSheet
        visible={shownPlayer !== null}
        onClose={() => setShownPlayer(null)}
        player={
          shownMember
            ? lobbyState?.playerOf(shownMember)
            : {
                name: profile.name ?? t('Player'),
                avatar: profile.avatar ?? null,
                level: profile.level,
                rating: profile.rating,
                rated_games: profile.games,
              }
        }
        online={shownMember ? !!lobbyState?.isOnline(shownMember) : undefined}
        now={lobbyState?.now() ?? Date.now()}
        myRating={ownCard ? undefined : profile.rating}
        onProfile={
          ownCard && onProfile
            ? guard(() => {
                setShownPlayer(null);
                onProfile?.();
              })
            : undefined
        }
      />
      {botHere && (
        <BotSheet
          visible={showBot}
          onClose={() => setShowBot(false)}
          level={botLevel(settings)}
          size={game.size}
          own={settings.botModel === 'own'}
          style={humanNetAvailable && botNetOf(settings) === 'human' ? humanStyleAt(game.size, botLevel(settings)) : null}
        />
      )}
    </SafeAreaView>
  );
}

/** A short description of a player action, kept as context for error reports. */
function describeAction(a: Action): string {
  if (a.type === 'tap') return `tap ${a.point}`;
  if (a.type === 'ai') return `ai ${a.decision.kind === 'play' ? a.decision.point : a.decision.kind}`;
  if (a.type === 'configure') return `configure ${JSON.stringify(a.changes)}`;
  return a.type;
}

/** Side padding of the strips and buttons; the board reaches closer to the screen edge. */
const SCREEN_GUTTER = 12;
/** How long the board takes to return to the latest move before a sheet opens over it. */
const BACK_TO_LATEST_MS = 450;
const BOARD_GUTTER = 3;
/** The least height a text band keeps beside the board, however short the screen: a two-line message. */
const TEXT_MIN = 46;
/** Face to face, both players see the Guide's notes, each at their own end. */
const BOTH_ENDS: readonly Color[] = ['black', 'white'];
const FACING_GAP = 6;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, paddingHorizontal: SCREEN_GUTTER, paddingTop: 6, paddingBottom: 10, gap: 8 },
  playerBay: {
    flexDirection: 'row',
    width: '100%',
    alignSelf: 'center',
  },
  // Inside the board's area, which reaches closer to the screen edge; this lines the card up with the one above.
  yourCard: { paddingHorizontal: SCREEN_GUTTER - BOARD_GUTTER },
  // On the line of the name beside it: the card's padding, then the height of its name row.
  connection: { flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: 4, flexShrink: 0, marginTop: 2, height: 20 },
  connectionText: { fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted },
  connectionLost: { color: colors.danger },
  topBarRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  title: { fontFamily: fonts.heavy, fontSize: 32, color: colors.text, paddingHorizontal: 8 },
  goal: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 23, color: colors.textMuted, paddingHorizontal: 8 },
  dimBoard: { opacity: 0.2 },
  replace: {
    marginHorizontal: 12,
    padding: 16,
    gap: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  replaceText: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: colors.text },
  replaceRow: { flexDirection: 'row', gap: 10 },
  panel: { flexGrow: 1, justifyContent: 'center', paddingVertical: 8 },
  setupPanel: { paddingVertical: 8 },
  // The menu has the top right corner of the screen to itself.
  menuRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  // The text bands and the board are centred together.
  boardArea: {
    flex: 1,
    minHeight: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: FACING_GAP,
    marginHorizontal: BOARD_GUTTER - SCREEN_GUTTER,
  },
  lookingBack: {
    ...StyleSheet.absoluteFill,
    borderRadius: 16,
    borderWidth: 3,
    borderColor: colors.lookingBackEdge,
    backgroundColor: colors.lookingBack,
  },
  boardContainer: {
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.5,
    shadowRadius: 14,
    elevation: 12,
  },
  contentFacing: { gap: 8 },
  flipped: { transform: [{ rotate: '180deg' }] },
  textBand: { paddingHorizontal: SCREEN_GUTTER },
  facingEnd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    maxWidth: 540,
    width: '100%',
    alignSelf: 'center',
  },
  // Without Teaching, a spacer above and the text below share the free height, centring the cards and board.
  boardAreaCentered: { justifyContent: 'flex-start' },
  centerSpacer: { flex: 1 },
  textBandCentered: { minHeight: TEXT_MIN, justifyContent: 'flex-start' },
});
