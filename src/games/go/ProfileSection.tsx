import { Pressable, StyleSheet, Text, View } from 'react-native';
import { isNewer } from '../../go/finished';
import { Level } from '../../go/rating';
import { finishedText, levelText, newerGameText } from './copy';
import { t } from '../../ui/i18n';
import type { KeptGame } from './prefs';
import { colors, fonts, radius } from '../../ui/theme';

export interface GoProfileSectionProps {
  level: Level;
  /** The player's Go rank, when ranks are on. */
  rank: string | null;
}

export interface GoHistoryProps {
  /** Finished games on this phone, newest first. */
  kept: readonly KeptGame[];
  nameOf: (playerId: string) => string | undefined;
  /** Shows a finished game on the board, at its result. */
  onOpenGame?: (gameId: string) => void;
  /** Signed in and in the family: finished games are also kept in the account. */
  inFamily: boolean;
  /** Whether this build has a family server to sign in to. */
  canJoin: boolean;
}

/** The top of Go's Stats: the player's level and rank. */
export function GoProfileSection(p: GoProfileSectionProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.label}>{t('Your level')}</Text>
      <Text style={styles.levelValue} testID="hub-level-value">
        {levelText(p.level)}
        {p.rank ? ` · ${p.rank}` : ''}
      </Text>
      <Text style={styles.hint}>{t('Set when you started. Your rank follows your games.')}</Text>
    </View>
  );
}

/** Go's finished games in Stats: each opens on the board at its result. */
export function GoHistory(p: GoHistoryProps) {
  return (
    <View style={styles.section} testID="hub-history">
      <Text style={styles.label}>{t('Finished games')}</Text>
      <Text style={styles.hint} testID="hub-history-hint">
        {p.inFamily
          ? t('Saved on this device and in your account.')
          : p.canJoin
            ? t('Saved on this device. Sign in and enter the family code to keep them in your account.')
            : t('Saved on this device.')}
      </Text>
      {p.kept.length === 0 ? (
        <Text style={styles.hint}>{t('Finished games show here.')}</Text>
      ) : (
        p.kept.map(({ game, uploaded, refused }) => {
          const rating = isNewer(game) ? undefined : game.meta.rating;
          const text = isNewer(game)
            ? newerGameText(game.endedAt)
            : finishedText(game, p.nameOf, rating ? rating.after - rating.before : null);
          const row = (
            <View style={styles.gameText}>
              <Text style={styles.gameTitle} numberOfLines={1}>
                {text.title}
              </Text>
              <Text style={styles.hint}>{text.result}</Text>
              <Text style={styles.hint}>{text.details}</Text>
              {p.inFamily && !uploaded && !refused && (
                <Text style={styles.hint} testID={`unsent-${game.id}`}>
                  {t('Not saved online yet')}
                </Text>
              )}
            </View>
          );
          return isNewer(game) ? (
            <View key={game.id} style={styles.gameRow} testID={`history-${game.id}`}>
              {row}
            </View>
          ) : p.onOpenGame ? (
            <Pressable
              key={game.id}
              style={styles.gameRow}
              testID={`history-${game.id}`}
              accessibilityRole="button"
              accessibilityLabel={`${t('Replay')}. ${text.title}. ${text.result}. ${text.details}`}
              onPress={() => p.onOpenGame?.(game.id)}
            >
              {row}
              <Text style={styles.replay}>{t('Replay')}</Text>
            </Pressable>
          ) : (
            <View key={game.id} style={styles.gameRow} testID={`history-${game.id}`}>
              {row}
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { backgroundColor: colors.surface, borderRadius: radius.md, padding: 16, gap: 10 },
  label: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  hint: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.textMuted },
  levelValue: { fontFamily: fonts.bold, fontSize: 16, color: colors.text },
  confirm: { gap: 10, padding: 14, borderRadius: radius.md, backgroundColor: colors.surfaceRaised },
  confirmText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text, textAlign: 'center' },
  confirmRow: { flexDirection: 'row', gap: 10 },
  gameRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  replay: { fontFamily: fonts.semibold, color: colors.accent, fontSize: 14 },
  gameText: { flex: 1, gap: 2 },
  gameTitle: { flexShrink: 1, fontFamily: fonts.bold, fontSize: 16, color: colors.text },
});
