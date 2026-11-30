import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Checkbox, Segmented } from './Buttons';
import { t } from './i18n';
import { colors, fonts, radius } from './theme';

/** Fewer learned moves than this and the card says the bot will still play much like the regular one. */
export const FEW_MOVES = 100;

/**
 * The choice of a bot that plays like the player: the tick, how much it learns from, and what it does and
 * does not do with the player's games. `about` says how it works for the game.
 */
export function OwnBotCard(p: {
  on: boolean;
  onChange: (on: boolean) => void;
  /** The choices that go with it, shown while it is on; `paced` is absent for a game where the bot's reply has no pause to set. */
  options: { steady: boolean; paced?: boolean };
  onOptions: (options: { steady: boolean; paced?: boolean }) => void;
  learned: { decisions: number; games: number; total: number };
  about: string;
  /** It is chosen elsewhere, among other bots, so the card has no tick of its own. */
  radio?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={[styles.own, p.on && styles.ownOn]}>
      {!p.radio && <Checkbox label={t('A bot that plays like me')} checked={p.on} testID="own-bot" onChange={p.onChange} />}
      <Text style={[styles.fine, styles.text]} testID="own-bot-learned">
        {t('Stays on this phone. Learns from {n} of your moves, spread over {g} of your {total} games.', {
          n: p.learned.decisions,
          g: p.learned.games,
          total: p.learned.total,
        })}
      </Text>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        testID="own-bot-how"
        hitSlop={8}
        style={[styles.how, styles.text]}
      >
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.accent} />
        <Text style={styles.howText}>{t('How it works')}</Text>
        <Ionicons name="information-circle-outline" size={16} color={colors.accent} />
      </Pressable>
      {open && (
        <Text style={[styles.fine, styles.text]} testID="own-bot-about">
          {p.about}
        </Text>
      )}
      {p.on && p.learned.decisions < FEW_MOVES && (
        <Text style={[styles.fine, styles.text]} testID="own-bot-few">
          {p.learned.decisions === 0
            ? t('None of your moves yet, so it will play much like the regular bot for now.')
            : t('Only {n} of your moves so far, so it will play much like the regular bot for now.', { n: p.learned.decisions })}
        </Text>
      )}
      {p.on && (
        <>
          <Segmented<'varied' | 'steady'>
            value={p.options.steady ? 'steady' : 'varied'}
            onChange={(v) => p.onOptions({ ...p.options, steady: v === 'steady' })}
            options={[
              { value: 'varied', label: t('Varied'), testID: 'own-bot-varied' },
              { value: 'steady', label: t('Steady'), testID: 'own-bot-steady' },
            ]}
          />
          <Text style={[styles.fine, styles.text]} testID="own-bot-style">
            {p.options.steady
              ? t('It always plays the move you would most likely play.')
              : t('It chooses among good moves the way you would, so games differ.')}
          </Text>
          {p.options.paced !== undefined && (
            <Checkbox
              label={t('Reply at my own pace')}
              checked={p.options.paced}
              testID="own-bot-paced"
              onChange={(paced) => p.onOptions({ ...p.options, paced })}
            />
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  own: {
    gap: 8,
    padding: 8,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSunken,
    borderWidth: 1,
    borderColor: colors.border,
  },
  ownOn: { borderColor: colors.accent },
  text: { paddingHorizontal: 6 },
  fine: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: colors.textMuted },
  how: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  howText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.accent },
});
