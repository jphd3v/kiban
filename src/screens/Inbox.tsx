import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '../ui/i18n';
import { colors, fonts, radius } from '../ui/theme';
import { waitedText } from './onlineText';
import type { OnlinePlay } from './useOnlinePlay';

/**
 * A row for an online game: who it is with, what it waits for, and either a button that acts on it or, when the
 * row itself opens the game, a chevron. `highlight` marks an invitation.
 */
export function GameRow(p: {
  rowRef?: React.RefObject<View | null>;
  testID: string;
  title: string;
  detail: string;
  avatar?: string | null;
  highlight?: boolean;
  /** On a card of its own colour, as the Online page's people are. */
  raised?: boolean;
  onPress?: () => void;
  action?: { label: string; testID: string; busy: boolean; disabled: boolean; primary?: boolean; onPress: () => void };
}) {
  const body = (
    <>
      {p.avatar !== undefined && (
        <View style={styles.animal} accessibilityElementsHidden>
          {p.avatar ? <Text style={styles.animalText}>{p.avatar}</Text> : <Ionicons name="person" size={20} color={colors.textMuted} />}
        </View>
      )}
      <View style={styles.text}>
        <Text style={styles.title}>{p.title}</Text>
        <Text style={styles.detail}>{p.detail}</Text>
      </View>
    </>
  );
  const a = p.action;
  if (!a)
    return (
      <Pressable
        ref={p.rowRef}
        testID={p.testID}
        accessibilityRole="button"
        accessibilityLabel={`${p.title}, ${p.detail}`}
        onPress={p.onPress}
        style={({ pressed }) => [styles.row, p.raised && styles.raised, p.highlight && styles.highlight, pressed && styles.pressed]}
      >
        {body}
        <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
      </Pressable>
    );
  return (
    <View ref={p.rowRef} testID={p.testID} style={[styles.row, p.raised && styles.raised, p.highlight && styles.highlight]}>
      {body}
      <Pressable
        testID={a.testID}
        accessibilityRole="button"
        accessibilityLabel={`${a.label}: ${p.title}`}
        accessibilityState={{ disabled: a.disabled || a.busy, busy: a.busy }}
        disabled={a.disabled || a.busy}
        onPress={a.onPress}
        style={({ pressed }) => [styles.action, a.primary ? styles.actionPrimary : styles.actionQuiet, pressed && styles.pressed]}
      >
        {a.busy ? (
          <ActivityIndicator size="small" color={a.primary ? colors.accentInk : colors.accent} />
        ) : (
          <Text style={[styles.actionText, a.primary && { color: colors.accentInk }]}>{a.label}</Text>
        )}
      </Pressable>
    </View>
  );
}

/**
 * Invitations to the player and games on their move. A row opens its board; Join joins first.
 */
export function Inbox(p: {
  play: OnlinePlay;
  nameOf: (id: string | null) => string | undefined;
  avatarOf: (id: string | null) => string | null;
  now: number;
  onOpen: (game: string, id: string) => void;
}) {
  const { play } = p;
  if (play.inbox.length === 0) return null;
  return (
    <View style={styles.inbox}>
      <Text style={styles.label}>{t('Waiting for you')}</Text>
      {play.problem && <Text style={styles.detail}>{play.problem}</Text>}
      {play.inbox.map((item) => {
        const title = t('{game} with {name}', { game: item.game.name, name: p.nameOf(item.other) ?? t('Opponent') });
        const waited = waitedText(item.since, p.now);
        const open = () => p.onOpen(item.game.id, item.live.id);
        return item.kind === 'invitation' ? (
          <GameRow
            key={item.live.id}
            testID={`inbox-${item.live.id}`}
            title={title}
            detail={`${t('Wants to play with you')} · ${t('asked {time} ago', { time: waited })}`}
            avatar={p.avatarOf(item.other)}
            highlight
            action={{
              label: t('Join'),
              testID: `inbox-join-${item.live.id}`,
              primary: true,
              busy: play.working === `join:${item.live.id}`,
              disabled: play.working !== null,
              onPress: () => play.join(item.game.id, item.live.id, open),
            }}
          />
        ) : (
          <GameRow
            key={item.live.id}
            testID={`inbox-${item.live.id}`}
            title={title}
            detail={`${t('Your move')} · ${t('waiting {time}', { time: waited })}`}
            avatar={p.avatarOf(item.other)}
            onPress={open}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  inbox: { gap: 8 },
  label: { fontFamily: fonts.bold, fontSize: 13, letterSpacing: 0.8, textTransform: 'uppercase', color: colors.textMuted },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surface,
  },
  raised: { backgroundColor: colors.surfaceRaised, borderColor: colors.surfaceRaised },
  highlight: { borderColor: colors.accent },
  pressed: { opacity: 0.7 },
  animal: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  animalText: { fontSize: 22, lineHeight: 28 },
  text: { flex: 1, gap: 2 },
  title: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  detail: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: colors.textMuted },
  action: { minHeight: 44, minWidth: 64, paddingHorizontal: 14, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  actionPrimary: { backgroundColor: colors.accent },
  actionQuiet: { borderWidth: 1, borderColor: colors.border },
  actionText: { fontFamily: fonts.bold, fontSize: 14, color: colors.text },
});
