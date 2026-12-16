import Ionicons from '@expo/vector-icons/Ionicons';
import { ComponentType, ReactNode, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { invitationsText, yourMoveText } from '../ui/familyText';
import { t } from '../ui/i18n';
import { CountBadge, MenuFooter, MenuRow } from '../ui/Menu';
import { colors, fonts, radius } from '../ui/theme';
import { GamesSplash } from './GamesSplash';

/** A game as its card on the Games screen shows it. */
export interface GameCard {
  id: string;
  name: string;
  inProgress?: boolean;
  opponent?: 'human' | 'bot' | 'online';
  yourMove?: number;
  /** The online game that waits for the player's move, when exactly one does. */
  yourMoveGame?: string;
  invitations?: number;
  /** The game's sketch, beside its name. */
  Emblem?: ComponentType<{ size: number }>;
}

/** The side of a game's sketch in its row. */
const EMBLEM = 52;

/** Where a card leads: the one online game that waits, the game in progress, or the game's menu (null). */
export type CardDestination = { to: 'match'; id: string } | { to: 'resume' } | null;

/**
 * Where a card's Continue leads when only one thing waits: that online game, or the game in progress.
 * Anything else opens the game's menu (null), where the player chooses.
 */
export function continueTo(g: GameCard): CardDestination {
  if (g.invitations) return null;
  if (g.yourMove === 1 && g.yourMoveGame && !g.inProgress) return { to: 'match', id: g.yourMoveGame };
  if (!g.yourMove && g.inProgress) return { to: 'resume' };
  return null;
}

/** What waits in a game, on its card: a game to go on with or an invitation; nothing when the game only waits to be played. */
function action(g: GameCard): { detail?: string; badge?: { count: number; label: string } } {
  if (g.yourMove) return { detail: t('Continue'), badge: { count: g.yourMove, label: yourMoveText(g.yourMove) } };
  if (g.inProgress) {
    const mode =
      g.opponent === 'human' ? t('Face to face') : g.opponent === 'bot' ? t('Bot') : g.opponent === 'online' ? t('Online') : null;
    return { detail: mode ? `${t('Continue')} · ${mode}` : t('Continue') };
  }
  if (g.invitations) return { detail: t('Accept an invitation'), badge: { count: g.invitations, label: invitationsText(g.invitations) } };
  return {};
}

/** The place the games are chosen from, in a build that holds more than one; they are listed in the order given. */
export function GamesScreen(p: {
  games: readonly GameCard[];
  /** Opens a game: at the destination given, else at its menu. */
  onOpen: (id: string, to: CardDestination) => void;
  /** The player as the profile chip shows them: their animal, else a person, and their name. */
  profile: { name: string | null; avatar: string | null };
  onProfile: () => void;
  onStats: () => void;
  onOnline?: () => void;
  /** Absent until the player joins the family. */
  waiting?: number;
  onFeedback: () => void;
  onSettings: () => void;
  /** Invitations and games waiting for a move. */
  inbox?: ReactNode;
  /** Brings the online games' counts up to date; called each time the screen is shown. */
  onRefresh?: () => void;
  /** The app opens here: the splash covers the screen until its sketches have flown into the rows. */
  intro?: boolean;
  onIntroDone?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { onRefresh } = p;
  useEffect(() => onRefresh?.(), [onRefresh]);
  // Where each row's sketch is, for the splash's sketches to fly into; the rows' own stay hidden until they land.
  const slots = useRef(new Map<string, View | null>()).current;
  const splash = !!p.intro;
  const { height, fontScale } = useWindowDimensions();
  const scrollFooter = height < 800 && fontScale > 1.3;
  const footer = (
    <MenuFooter
      onFeedback={p.onFeedback}
      onStats={p.onStats}
      onSettings={p.onSettings}
      testIDs={{ feedback: 'games-feedback', stats: 'games-stats', settings: 'games-settings', about: 'games-about' }}
    />
  );
  const online = p.waiting === undefined ? t('Play online with your family') : t('Online');
  return (
    <View style={styles.frame}>
      <View style={[styles.screen, { paddingTop: insets.top + 12, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <Text style={styles.title}>{t('Games')}</Text>
          <Pressable
            testID="games-profile"
            accessibilityRole="button"
            accessibilityLabel={t('Profile')}
            onPress={p.onProfile}
            hitSlop={6}
            style={({ pressed }) => [styles.profile, pressed && styles.pressed]}
          >
            {p.profile.avatar ? (
              <Text style={styles.avatar}>{p.profile.avatar}</Text>
            ) : (
              <Ionicons name="person-circle-outline" size={22} color={colors.accent} />
            )}
            <Text style={styles.profileText} numberOfLines={1}>
              {p.profile.name ?? t('Profile')}
            </Text>
          </Pressable>
        </View>
        {p.onOnline && (
          <Pressable
            testID="games-online"
            accessibilityRole="button"
            accessibilityLabel={p.waiting ? `${online}, ${t('Waiting for you')}: ${p.waiting}` : undefined}
            onPress={p.onOnline}
            style={({ pressed }) => [styles.online, pressed && styles.pressed]}
          >
            <Ionicons name="globe-outline" size={24} color={colors.accent} />
            <View style={styles.onlineText}>
              <Text style={styles.onlineTitle}>{online}</Text>
              {p.waiting === 0 && <Text style={styles.onlineDetail}>{t('No games waiting')}</Text>}
            </View>
            {!!p.waiting && <CountBadge count={p.waiting} testID="games-online-badge" />}
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>
        )}
        <ScrollView style={styles.scroll} contentContainerStyle={styles.list} persistentScrollbar>
          {p.inbox}
          {p.games.map((g) => (
            <MenuRow
              key={g.id}
              icon="grid-outline"
              title={t(g.name)}
              {...action(g)}
              leading={
                g.Emblem && (
                  <View ref={(v) => void slots.set(g.id, v)} collapsable={false} style={[styles.emblem, splash && styles.hidden]}>
                    <g.Emblem size={EMBLEM} />
                  </View>
                )
              }
              testID={`games-${g.id}`}
              onPress={() => p.onOpen(g.id, continueTo(g))}
            />
          ))}
          {scrollFooter && footer}
        </ScrollView>
        {!scrollFooter && footer}
      </View>
      {splash && <GamesSplash games={p.games} slots={slots} testID="games-splash" onClose={p.onIntroDone ?? (() => {})} />}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.background, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16 },
  title: { fontFamily: fonts.bold, fontSize: 28, color: colors.text },
  // As Go's menu shows the player, so every menu has them in the same place.
  profile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    flexShrink: 1,
  },
  avatar: { fontSize: 18, lineHeight: 22 },
  profileText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text, flexShrink: 1 },
  pressed: { opacity: 0.7 },
  online: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    marginHorizontal: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
  },
  onlineText: { flex: 1 },
  onlineTitle: { fontFamily: fonts.bold, fontSize: 16, color: colors.text },
  onlineDetail: { fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted },
  scroll: { flex: 1 },
  list: { paddingHorizontal: 16, gap: 10 },
  emblem: { width: EMBLEM, height: EMBLEM, marginVertical: -6 },
  hidden: { opacity: 0 },
});
