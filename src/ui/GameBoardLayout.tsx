import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, IconButton } from './Buttons';
import { t } from './i18n';
import { LastMove } from './LastMove';
import { MenuFooter, TextLink } from './Menu';
import { CaptureTally } from './SeatCard';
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
  links,
  choices,
  notice,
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
  /** Rules and Settings, at the foot of the screen while ☰ gives way to the ways to play. */
  links?: { onRules: () => void; onStats?: () => void; onSettings: () => void };
  /** The ways to play, over the dimmed board. The cards and ☰ give way to them: nothing is being played. */
  choices?: ReactNode;
  notice: string | null;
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
  const text = (
    <Text style={styles.status} numberOfLines={facing ? 2 : undefined} testID={`${id}-status`} accessibilityLiveRegion="polite">
      {shownNotice ?? ''}
    </Text>
  );
  const status = loading ? (
    <View style={styles.loading}>
      <ActivityIndicator size="small" color={colors.accent} testID={`${id}-loading`} />
      {text}
    </View>
  ) : (
    text
  );
  return (
    <>
      {/* Face to face, each player's ☰ is at their own end; the way back stays at the top. */}
      <View style={styles.menu}>
        <TextLink label={t('Games')} icon="arrow-back" testID={`${id}-games`} onPress={onGames} />
        {!facing && !choices && options}
      </View>
      {choices && title && <Text style={styles.title}>{title}</Text>}
      {choices && goal && <Text style={styles.goal}>{goal}</Text>}
      <View style={styles.area} testID={`${id}-board-area`}>
        {facing && (
          <View style={[styles.statusSlot, styles.flipped]} testID={`${id}-far-status`}>
            {topTurn && status}
          </View>
        )}
        {!choices && (
          <View style={[styles.end, facing && styles.flipped]} testID={`${id}-top-player`}>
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
          <View style={[styles.board, !!choices && styles.dimBoard]}>
            <CaptureTally value={tally}>{children}</CaptureTally>
            {earlier && <View pointerEvents="none" style={styles.lookingBack} testID={`${id}-looking-back`} />}
          </View>
        </View>
        {choices && (
          <ScrollView style={StyleSheet.absoluteFill} contentContainerStyle={styles.choices} showsVerticalScrollIndicator={false}>
            {choices}
          </ScrollView>
        )}
        {!choices && (
          <View style={styles.end} testID={`${id}-bottom-player`}>
            <CaptureTally value={lastMove && !lastMove.top ? tally : null}>{bottom}</CaptureTally>
            {!lastMove?.top && move}
            {facing && options}
          </View>
        )}
        {!choices && !look && undo && (
          <View style={styles.steps} testID={`${id}-steps`}>
            <IconButton
              label={t('Undo')}
              icon="arrow-undo-outline"
              testID={`${id}-undo`}
              size={44}
              quiet
              disabled={!undo.enabled}
              onPress={undo.run}
            />
          </View>
        )}
        {!choices && look && (
          <View style={styles.steps} testID={`${id}-steps`}>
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
          </View>
        )}
        {/* Over the choices it would take the touches meant for their foot. */}
        {!choices &&
          (facing ? (
            <View style={styles.statusSlot} testID={`${id}-near-status`}>
              {!topTurn && status}
            </View>
          ) : (
            status
          ))}
      </View>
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

const styles = StyleSheet.create({
  menu: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  area: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  end: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 4, gap: 12 },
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
  steps: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 4 },
  goal: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 23, color: colors.textMuted, paddingHorizontal: 20, marginTop: 6 },
  links: { paddingBottom: 8 },
  title: { fontFamily: fonts.heavy, fontSize: 32, color: colors.text, paddingHorizontal: 20, marginTop: 8 },
  choices: { flexGrow: 1, justifyContent: 'center', paddingVertical: 8 },
  statusSlot: { height: 38, alignSelf: 'stretch' },
  status: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    lineHeight: 19,
    color: colors.textMuted,
    textAlign: 'center',
    paddingHorizontal: 16,
    minHeight: 38,
  },
  loading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  presence: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  presenceText: { fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, flexShrink: 1 },
  offline: { color: colors.danger },
});
