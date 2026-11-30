import Ionicons from '@expo/vector-icons/Ionicons';
import { ComponentType, ReactNode, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { invitationsText, yourMoveText } from '../ui/familyText';
import { t } from '../ui/i18n';
import { MenuFooter, MenuRow } from '../ui/Menu';
import { colors, fonts, radius } from '../ui/theme';
import { GamesSplash } from './GamesSplash';

/** A game as its card on the Games screen shows it. */
export interface GameCard {
  id: string;
  name: string;
  inProgress?: boolean;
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
  if (g.inProgress) return { detail: t('Continue') };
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
  onFeedback: () => void;
  onSettings: () => void;
  /** Online play above the games: what waits for the player, or a line leading to the family. */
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
  return (
    <View style={styles.frame}>
      <View style={[styles.screen, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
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
        <ScrollView contentContainerStyle={styles.list}>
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
        </ScrollView>
        <MenuFooter
          onFeedback={p.onFeedback}
          onSettings={p.onSettings}
          testIDs={{ feedback: 'games-feedback', settings: 'games-settings', about: 'games-about' }}
        />
      </View>
      {splash && <GamesSplash games={p.games} slots={slots} testID="games-splash" onClose={p.onIntroDone ?? (() => {})} />}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 16, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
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
  list: { gap: 12 },
  emblem: { width: EMBLEM, height: EMBLEM, marginVertical: -6 },
  hidden: { opacity: 0 },
});
