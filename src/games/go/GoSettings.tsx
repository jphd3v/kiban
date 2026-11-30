import { StyleSheet, Text } from 'react-native';
import { Checkbox } from '../../ui/Buttons';
import { t } from '../../ui/i18n';
import { Section, SoundRows } from '../../ui/OptionsSheet';
import { colors, fonts } from '../../ui/theme';
import type { Choices } from './usePrefs';

/**
 * Go's part of the Settings page: the board, how a game runs and the hints from the lightest to the Coach.
 * `quick` gives the hints' switches the game sheet's test ids. `online`: the game on screen is an online one,
 * where the Coach stays off whatever the player chose.
 */
export function GoSettings(p: { choices: Choices; quick?: boolean; online?: boolean }) {
  const { choices } = p;
  const id = (inOptions: string, inSheet: string) => (p.quick ? `quick-${inSheet}` : inOptions);
  return (
    <>
      <Section icon="options-outline" title={t('Board and sound')}>
        <Checkbox label={t('Coordinates')} checked={choices.coordinates.value} testID="coordinates" onChange={choices.coordinates.set} />
        <Checkbox label={t('Star points')} checked={choices.starPoints.value} testID="star-points" onChange={choices.starPoints.set} />
        <SoundRows choices={choices} />
      </Section>

      <Section icon="play-outline" title={t('Play')}>
        <Checkbox
          label={t('Tap twice to place a stone')}
          checked={choices.confirmMoves.value}
          testID="confirm-moves"
          onChange={choices.confirmMoves.set}
        />
        <Checkbox
          label={t('Count the score step by step')}
          checked={choices.countSteps.value}
          testID="count-steps"
          onChange={choices.countSteps.set}
        />
        <Checkbox label={t('Show Go ranks')} checked={choices.showRanks.value} testID="show-ranks" onChange={choices.showRanks.set} />
      </Section>

      <Section icon="bulb-outline" title={t('Hints')}>
        <Checkbox
          label={t('Liberties')}
          checked={choices.showLiberties.value}
          testID={id('show-liberties', 'liberties')}
          onChange={choices.showLiberties.set}
        />
        <Checkbox
          label={t('Groups')}
          checked={choices.showGroups.value}
          testID={id('show-groups', 'groups')}
          onChange={choices.showGroups.set}
        />
        <Checkbox
          label={t('Territory')}
          checked={choices.showTerritory.value}
          testID={id('show-territory', 'territory')}
          onChange={choices.showTerritory.set}
        />
        <Checkbox
          label={t('Likely areas')}
          checked={choices.likelyAreas.value}
          testID={id('likely-areas', 'likely')}
          onChange={choices.likelyAreas.set}
        />
        <Checkbox
          label={t('Score estimate')}
          checked={choices.scoreEstimate.value}
          testID={id('score-estimate', 'estimate')}
          onChange={choices.scoreEstimate.set}
        />
        <Checkbox
          label={t('Show the Coach')}
          checked={choices.teaching.value && !p.online}
          disabled={p.online}
          testID={id('opt-teaching', 'teaching')}
          onChange={choices.teaching.set}
        />
        <Text style={styles.note}>
          {p.online
            ? t('Off in online games, where you play without its help.')
            : t(
                'The bot’s strongest moves, what your last move cost and stones in danger. Games played with it don’t count for your rating.',
              )}
        </Text>
      </Section>
    </>
  );
}

const styles = StyleSheet.create({
  note: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.textMuted },
});
