import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { OwnFit } from '../learn/own';
import { Button } from '../ui/Buttons';
import { t } from '../ui/i18n';
import { colors, fonts, radius } from '../ui/theme';

type State = { step: 'idle' } | { step: 'working' } | { step: 'done'; fit: OwnFit | null };

const percent = (x: number) => Math.round(x * 100);

/**
 * How well the player's own bot knows them: tried on their latest games, learned from the ones before. It
 * takes a moment on a phone, so it runs when asked.
 */
export function OwnFitCard(p: { run: () => Promise<OwnFit | null> }) {
  const [state, setState] = useState<State>({ step: 'idle' });
  const check = () => {
    setState({ step: 'working' });
    // A moment for the card to show it is working before the phone is busy with it.
    setTimeout(() => {
      p.run().then(
        (fit) => setState({ step: 'done', fit }),
        () => setState({ step: 'done', fit: null }),
      );
    }, 50);
  };
  const done = state.step === 'done' ? state.fit : undefined;
  return (
    <View style={styles.card} testID="own-fit">
      {state.step === 'done' && state.fit && done && (
        <>
          <Text style={styles.rowTitle} testID="own-fit-result">
            {t('It would pick your move {own}% of the time.', { own: percent(done.own) })}
          </Text>
          <Text style={styles.hint}>
            {t('Tried on your latest {n} moves. Before learning from you it would pick it {start}% of the time.', {
              n: done.tested,
              start: percent(done.start),
            })}
          </Text>
        </>
      )}
      {state.step === 'done' && !state.fit && (
        <Text style={styles.hint} testID="own-fit-none">
          {t('Not enough games yet to tell. It needs your moves in several games.')}
        </Text>
      )}
      {state.step === 'working' && <Text style={styles.hint}>{t('Checking…')}</Text>}
      {state.step !== 'working' && (
        <Button
          label={state.step === 'done' ? t('Check again') : t('Check how well it knows you')}
          testID="own-fit-check"
          onPress={check}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 8,
    padding: 16,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowTitle: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: colors.text },
  hint: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.textMuted },
});
