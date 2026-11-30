import Ionicons from '@expo/vector-icons/Ionicons';
import { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { AboutLine } from './AboutLine';
import { t } from './i18n';
import { colors, fonts, radius } from './theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** A large row that leads somewhere: the main menu's ways to play, the welcome's first choice, the game's ☰ menu. */
/** `chevron` (on by default) marks a row that leads to another page; a row that acts in place goes without. */
export function MenuRow(p: {
  icon: IconName;
  title: string;
  detail?: string;
  testID: string;
  onPress: () => void;
  primary?: boolean;
  chevron?: boolean;
  /** Waiting on the server: a spinner replaces the chevron and the row cannot be pressed again. */
  busy?: boolean;
  /** A count waiting for the player, shown as a number before the chevron, and its spoken words. */
  badge?: { count: number; label: string };
  /** Shown in place of the icon: a game's picture on the Games screen. */
  leading?: ReactNode;
}) {
  const ink = p.primary ? colors.accentInk : colors.text;
  const badge = p.badge && p.badge.count > 0 ? p.badge : null;
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={[p.title, p.detail, badge?.label].filter(Boolean).join(', ')}
      onPress={p.onPress}
      disabled={p.busy}
      accessibilityState={{ busy: !!p.busy }}
      style={({ pressed }) => [styles.row, p.primary && styles.rowPrimary, pressed && styles.pressed]}
    >
      {p.leading ?? <Ionicons name={p.icon} size={26} color={p.primary ? colors.accentInk : colors.accent} />}
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color: ink }]}>{p.title}</Text>
        {p.detail && (
          <Text style={[styles.rowDetail, p.primary && { color: colors.accentInk }]} numberOfLines={2}>
            {p.detail}
          </Text>
        )}
      </View>
      {badge && <CountBadge count={badge.count} testID={`${p.testID}-badge`} />}
      {p.busy ? (
        <ActivityIndicator size="small" color={p.primary ? colors.accentInk : colors.accent} testID={`${p.testID}-busy`} />
      ) : (
        p.chevron !== false && <Ionicons name="chevron-forward" size={20} color={p.primary ? colors.accentInk : colors.textMuted} />
      )}
    </Pressable>
  );
}

/** A small round count, for things waiting for the player. It sits in something accessible, whose label says it in words. */
export function CountBadge({ count, testID }: { count: number; testID: string }) {
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText} testID={testID}>
        {count}
      </Text>
    </View>
  );
}

export function TextLink({ label, icon, testID, onPress }: { label: string; icon: IconName; testID: string; onPress: () => void }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={20} color={colors.accent} />
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

/** Back to the Games screen from the top of a game's menu, named, so it doesn't read as one more way to close the menu. */
export function GamesLink({ testID, onPress }: { testID: string; onPress: () => void }) {
  return (
    <View style={styles.gamesLink}>
      <TextLink label={t('Games')} icon="arrow-back" testID={testID} onPress={onPress} />
    </View>
  );
}

/** The foot of the menus: Rules (when there are rules to show), Feedback (where it lives) and Settings, then the licence line when there is an `about` testID for it. */
export function MenuFooter(p: {
  onRules?: () => void;
  onStats?: () => void;
  onFeedback?: () => void;
  onSettings: () => void;
  testIDs: { rules?: string; stats?: string; feedback?: string; settings: string; about?: string };
}) {
  return (
    <View style={styles.footer}>
      <View style={styles.links}>
        {p.onRules && <TextLink label={t('Rules')} icon="help-circle-outline" testID={p.testIDs.rules ?? 'rules'} onPress={p.onRules} />}
        {p.onStats && (
          <TextLink label={t('Stats')} icon="stats-chart-outline" testID={p.testIDs.stats ?? 'stats-link'} onPress={p.onStats} />
        )}
        {p.onFeedback && (
          <TextLink
            label={t('Feedback')}
            icon="chatbubble-ellipses-outline"
            testID={p.testIDs.feedback ?? 'feedback'}
            onPress={p.onFeedback}
          />
        )}
        <TextLink label={t('Settings')} icon="options-outline" testID={p.testIDs.settings} onPress={p.onSettings} />
      </View>
      {p.testIDs.about && <AboutLine testID={p.testIDs.about} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 72,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  rowPrimary: { backgroundColor: colors.accent },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: fonts.bold, fontSize: 18 },
  rowDetail: { fontFamily: fonts.medium, fontSize: 14, color: colors.textMuted },
  badge: {
    minWidth: 26,
    height: 26,
    paddingHorizontal: 7,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  badgeText: { fontFamily: fonts.bold, fontSize: 14, color: colors.accentInk },
  footer: { marginTop: 'auto', gap: 14 },
  // The link's own padding would push its arrow in from the menu's edge.
  gamesLink: { alignSelf: 'flex-start', marginLeft: -8, marginBottom: -8 },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 20, rowGap: 8, marginTop: 8 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 8 },
  linkText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  pressed: { opacity: 0.7 },
});
