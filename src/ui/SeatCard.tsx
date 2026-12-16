import { createContext, useContext, type ReactNode, type RefObject } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from './i18n';
import { ThinkingDots } from './ThinkingDots';
import { colors, fonts } from './theme';

/** The last mover's count, shared with the board for the duration of a capture. */
export const TallyLight = createContext<Animated.Value | undefined>(undefined);
export const CaptureTally = createContext<RefObject<Text | null> | null>(null);

/**
 * A player's name with their piece, or their animal and a small piece beside the name, and a detail under
 * the name (the pieces taken, the discs on the board). A ring around the disc marks the player to move.
 */
export function SeatCard({
  testID,
  name,
  avatar,
  active,
  thinking,
  detail,
  tally,
  piece,
  onPress,
}: {
  testID: string;
  name: string;
  /** An emoji; null shows the player's piece in the disc. */
  avatar: string | null;
  active: boolean;
  /** Dots after the name while this player's move is on its way (the bot, an online opponent). */
  thinking?: boolean;
  detail?: string;
  /** The detail counts pieces this player has taken. */
  tally?: boolean;
  /** The player's piece, large in the disc or small beside the name. */
  piece: (size: 'large' | 'small') => ReactNode;
  /** Opens the player's card; without it the card is only read. */
  onPress?: () => void;
}) {
  const target = useContext(CaptureTally);
  const count = tally ? target : null;
  const light = useContext(TallyLight);
  return (
    <Pressable
      style={styles.card}
      testID={testID}
      accessible
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      accessibilityLabel={[`${name}${active ? t(', to play') : ''}`, detail].filter(Boolean).join(', ')}
      accessibilityLiveRegion={active ? 'polite' : 'none'}
    >
      {/* The ring is always there, transparent when idle, so the card does not move as turns change. */}
      <View style={[styles.disc, active && styles.discActive]}>
        {avatar === null ? (
          // A raised backing, so a black piece does not vanish into the dark screen.
          <View style={styles.avatarDisc}>{piece('large')}</View>
        ) : (
          <View style={styles.avatarDisc}>
            <Text style={styles.avatar} importantForAccessibility="no">
              {avatar}
            </Text>
          </View>
        )}
      </View>
      <View style={styles.text}>
        <View style={styles.titleRow}>
          <Text style={[styles.name, active && styles.nameActive]} numberOfLines={1}>
            {name}
          </Text>
          {avatar !== null && <View style={styles.mark}>{piece('small')}</View>}
          {thinking && <ThinkingDots />}
        </View>
        {detail !== undefined && (
          <Animated.Text
            maxFontSizeMultiplier={1.4}
            ref={count}
            testID={count ? 'capture-tally' : undefined}
            style={[
              styles.detail,
              target &&
                light && {
                  color: light.interpolate({ inputRange: [0, 1], outputRange: [colors.textMuted, colors.accent] }),
                  transform: [{ scale: light.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }],
                },
            ]}
            numberOfLines={1}
          >
            {detail}
          </Animated.Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2 },
  disc: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  discActive: { borderColor: colors.accent },
  avatarDisc: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: { fontSize: 19, lineHeight: 24, textAlign: 'center' },
  name: { fontFamily: fonts.semibold, fontSize: 15, color: colors.textMuted, flexShrink: 1 },
  text: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  detail: { alignSelf: 'flex-start', marginTop: 1, fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted },
  nameActive: { fontFamily: fonts.heavy, color: colors.text },
  // A box the size of the small piece, so the name keeps its place.
  mark: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
});
