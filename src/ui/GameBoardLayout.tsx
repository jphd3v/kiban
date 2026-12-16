import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { ActivityIndicator, Animated, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, IconButton } from './Buttons';
import { t } from './i18n';
import { LastMove } from './LastMove';
import { GameMenu, MenuFooter, TextLink } from './Menu';
import { CaptureTally, TallyLight } from './SeatCard';
import { Sheet } from './Sheet';
import { colors, fonts } from './theme';
import type { LookBack } from './useLookBack';

export function GameBoardLayout({
  id,
  facing,
  topTurn,
  top,
  bottom,
  lastMove,
  options,
  farOptions,
  onGames,
  onBack,
  title,
  goal,
  Emblem,
  links,
  choices,
  notice,
  finished,
  compact,
  shortResult,
  resultLight,
  tallyLight,
  onNewGame,
  loading,
  family,
  opponent,
  lookBack,
  undo,
  children,
}: {
  id: string;
  facing: boolean;
  topTurn: boolean;
  top: ReactNode;
  bottom: ReactNode;
  lastMove?: { top: boolean; text: string; replay?: () => void } | null;
  options: ReactNode;
  farOptions: ReactNode;
  /** Back to the Games screen. */
  onGames: () => void;
  /** Android's back: absent when the screen leaves it to the system. */
  onBack?: () => void;
  /** The game's name, heading the screen while it offers the ways to play. */
  title?: string;
  /** The game's goal in a sentence, under the title. */
  goal?: string;
  Emblem?: ComponentType<{ size: number }>;
  /** Rules and Settings, at the foot of the screen while ☰ gives way to the ways to play. */
  links?: { onRules: () => void; onStats?: () => void; onSettings: () => void };
  /** The ways to play, over the dimmed board. The cards and ☰ give way to them: nothing is being played. */
  choices?: ReactNode;
  notice: string | null;
  finished?: boolean;
  compact?: boolean;
  shortResult?: string | null;
  resultLight?: Animated.Value;
  tallyLight?: Animated.Value;
  onNewGame?: () => void;
  /** The online game is being fetched: a spinner stands beside the notice. */
  loading?: boolean;
  family: {
    online: boolean;
    isOnline: (id: string) => boolean;
    playerOf: (id: string | null) => { last_seen_at?: string | null } | undefined;
    now: () => number;
  } | null;
  opponent: string | null;
  /**
   * Stepping through the moves under the board: an online game's while it is played, or a finished
   * game's under review, which also has Done to leave it.
   */
  lookBack?: { look: LookBack; onDone?: () => void } | null;
  /** Takes back a move in a game on this phone: the player's last against the bot, the last face to face. */
  undo?: { enabled: boolean; run: () => void } | null;
  children: ReactNode;
}) {
  const back = useRef(onBack);
  const tally = useRef<Text>(null);
  back.current = onBack;
  const handlesBack = !!onBack;
  useEffect(() => {
    if (!handlesBack) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      back.current?.();
      return true;
    });
    return () => listener.remove();
  }, [handlesBack]);
  const connected = family?.online;
  const online = !!opponent && !!family?.isOnline(opponent);
  const seen = opponent && family?.playerOf(opponent)?.last_seen_at;
  const minutes = seen && family ? Math.max(1, Math.round((family.now() - Date.parse(seen)) / 60_000)) : null;
  const presence = !family
    ? null
    : !connected
      ? t('Offline. Trying again…')
      : online
        ? t('Online now')
        : minutes === null || Number.isNaN(minutes)
          ? null
          : minutes < 60
            ? t('Seen {n} min ago', { n: minutes })
            : minutes < 1440
              ? t('Seen {n} h ago', { n: Math.round(minutes / 60) })
              : t('Seen {n} d ago', { n: Math.round(minutes / 1440) });
  const look = lookBack?.look;
  const move = lastMove && <LastMove id={id} text={lastMove.text} replay={lastMove.replay} />;
  const earlier = !!look && look.n !== null && !look.replaying;
  const shownNotice = !earlier
    ? notice
    : look.arrived
      ? t('A new move came in. Tap Latest to see it.')
      : t('Looking back: move {n} of {total}', { n: look.shown, total: look.total });
  const result = finished && !earlier;
  const summary = result && shortResult && shortResult !== shownNotice ? shortResult : null;
  const text = (far: boolean) =>
    summary && shownNotice ? (
      <ResultSummary id={id} far={far} summary={summary} notice={shownNotice} />
    ) : (
      <Text
        style={[styles.status, result && styles.result]}
        testID={far && result ? `${id}-status-top` : `${id}-status`}
        accessibilityRole={result ? 'header' : undefined}
        accessibilityLiveRegion={far && result ? 'none' : 'polite'}
      >
        {shownNotice ?? ''}
      </Text>
    );
  const status = (far: boolean) => (
    <View style={[styles.statusSlot, far && styles.flipped]} testID={`${id}-${far ? 'far' : 'near'}-status`}>
      {(result || !facing || far === topTurn) && (
        <ScrollView key={result ? 'result' : 'notice'} contentContainerStyle={styles.message} persistentScrollbar>
          {loading && <ActivityIndicator size="small" color={colors.accent} testID={`${id}-loading`} />}
          {result && resultLight ? (
            <Animated.View style={{ opacity: resultLight, alignSelf: 'stretch', alignItems: 'center' }}>{text(far)}</Animated.View>
          ) : (
            text(far)
          )}
        </ScrollView>
      )}
    </View>
  );
  return (
    <>
      {/* Face to face, each player's ☰ is at their own end; the way back stays at the top. */}
      <View style={styles.menu}>
        <TextLink label={t('Games')} icon="arrow-back" testID={`${id}-games`} onPress={onGames} />
        {!facing && !choices && options}
      </View>
      <TallyLight value={tallyLight}>
        <View style={[styles.area, !!choices && styles.withMenu]} testID={`${id}-board-area`}>
          {!choices && (facing ? status(true) : <View style={styles.spacer} />)}
          {!choices && (
            <View style={[styles.end, compact && styles.compact, facing && styles.flipped]} testID={`${id}-top-player`}>
              <CaptureTally value={lastMove?.top ? tally : null}>{top}</CaptureTally>
              {lastMove?.top && move}
              {presence && (
                <View style={styles.presence} accessible accessibilityLabel={presence} testID={`${id}-presence`}>
                  <Ionicons
                    name={connected ? 'cloud-done-outline' : 'cloud-offline-outline'}
                    size={20}
                    color={!connected ? colors.danger : online ? colors.online : colors.textMuted}
                  />
                  {/* An online opponent needs only the green icon; the text says when they were last seen. */}
                  {!(connected && online) && (
                    <Text style={[styles.presenceText, !connected && styles.offline]} numberOfLines={1}>
                      {presence}
                    </Text>
                  )}
                </View>
              )}
              {facing && farOptions}
            </View>
          )}
          <View style={styles.boardSlot}>
            <View
              style={[styles.board, !!choices && styles.dimBoard]}
              pointerEvents={choices ? 'none' : 'auto'}
              importantForAccessibility={choices ? 'no-hide-descendants' : 'auto'}
            >
              <CaptureTally value={tally}>{children}</CaptureTally>
              {earlier && <View pointerEvents="none" style={styles.lookingBack} testID={`${id}-looking-back`} />}
            </View>
          </View>
          {choices && (
            <GameMenu title={title} goal={goal} Emblem={Emblem}>
              {choices}
            </GameMenu>
          )}
          {!choices && (
            <View style={[styles.end, compact && styles.compact]} testID={`${id}-bottom-player`}>
              <CaptureTally value={lastMove && !lastMove.top ? tally : null}>{bottom}</CaptureTally>
              {!lastMove?.top && move}
              {facing && options}
            </View>
          )}
          {!choices && status(false)}
        </View>
      </TallyLight>
      {!choices && (
        <Animated.View
          style={[
            styles.steps,
            result && resultLight && { opacity: resultLight.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) },
          ]}
          testID={`${id}-steps`}
        >
          {!look && undo && (
            <IconButton
              label={t('Undo')}
              icon="arrow-undo-outline"
              testID={`${id}-undo`}
              size={44}
              quiet
              disabled={!undo.enabled}
              onPress={undo.run}
            />
          )}
          {look && (
            <>
              {lookBack.onDone && (
                <IconButton
                  label={t('First move')}
                  icon="play-skip-back"
                  testID={`${id}-start`}
                  size={44}
                  quiet
                  disabled={!look.back}
                  onPress={look.toStart}
                />
              )}
              <IconButton
                label={t('Back')}
                icon="play-back"
                testID={`${id}-back`}
                size={44}
                quiet
                disabled={!look.back}
                onPress={look.toBack}
              />
              <IconButton
                label={t('Forward')}
                icon="play-forward"
                testID={`${id}-forward`}
                size={44}
                quiet
                disabled={!look.forward}
                onPress={look.toForward}
              />
              {lookBack.onDone ? (
                <>
                  <IconButton
                    label={t('Last move')}
                    icon="play-skip-forward"
                    testID={`${id}-end`}
                    size={44}
                    quiet
                    disabled={!look.forward}
                    onPress={look.toLatest}
                  />
                  <Button label={t('Done')} icon="checkmark" testID={`${id}-review-done`} variant="primary" onPress={lookBack.onDone} />
                </>
              ) : (
                earlier && (
                  <Button label={t('Latest')} icon="play-forward" testID={`${id}-latest`} variant="primary" onPress={look.toLatest} />
                )
              )}
            </>
          )}
          {onNewGame && !earlier && (
            <Button label={t('New game')} icon="refresh" variant="primary" flex testID={`${id}-new-game`} onPress={onNewGame} />
          )}
        </Animated.View>
      )}
      {choices && links && (
        <View style={styles.links}>
          <MenuFooter
            onRules={links.onRules}
            onStats={links.onStats}
            onSettings={links.onSettings}
            testIDs={{ rules: `${id}-rules`, stats: `${id}-stats`, settings: `${id}-settings` }}
          />
        </View>
      )}
    </>
  );
}

function ResultSummary({ id, far, summary, notice }: { id: string; far: boolean; summary: string; notice: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        testID={`${id}-result-details${far ? '-top' : ''}`}
        accessibilityRole="button"
        accessibilityLabel={notice}
        accessibilityState={{ expanded: open }}
        accessibilityLiveRegion={far ? 'none' : 'polite'}
        onPress={() => setOpen(true)}
        style={styles.summary}
      >
        <Text
          testID={far ? `${id}-status-top` : `${id}-status`}
          style={[styles.status, styles.result, styles.short]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {summary}
        </Text>
        <Ionicons name="chevron-down" color={colors.accent} size={19} />
      </Pressable>
      {open && (
        <Sheet visible from={far ? 'top' : 'bottom'} onClose={() => setOpen(false)}>
          <Text style={[styles.status, styles.result, far && styles.flipped]}>{notice}</Text>
        </Sheet>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  menu: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  area: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  end: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 4, gap: 12 },
  compact: { paddingHorizontal: 8, paddingVertical: 2, gap: 6 },
  summary: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
  short: { fontSize: 18, lineHeight: 22, flexShrink: 1 },
  flipped: { transform: [{ rotate: '180deg' }] },
  boardSlot: { alignSelf: 'stretch', alignItems: 'center' },
  board: { borderRadius: 8, elevation: 8, shadowColor: '#000' },
  dimBoard: { opacity: 0.2 },
  lookingBack: {
    ...StyleSheet.absoluteFill,
    borderRadius: 16,
    borderWidth: 3,
    borderColor: colors.lookingBackEdge,
    backgroundColor: colors.lookingBack,
  },
  steps: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 16,
    minHeight: 68,
  },
  withMenu: { paddingTop: 80, overflow: 'hidden' },
  links: { paddingBottom: 8 },
  spacer: { flex: 0.6 },
  statusSlot: { flex: 1, alignSelf: 'stretch' },
  message: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, gap: 8 },
  status: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    lineHeight: 19,
    color: colors.textMuted,
    textAlign: 'center',
  },
  result: { fontFamily: fonts.heavy, fontSize: 21, lineHeight: 28, color: colors.accent },
  presence: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  presenceText: { fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, flexShrink: 1 },
  offline: { color: colors.danger },
});
