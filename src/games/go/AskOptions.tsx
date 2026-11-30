import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { handicapFor } from '../../go/rating';
import { maxHandicap } from '../../go/rules';
import type { BoardSize } from '../../go/session';
import type { AskOptionsProps } from '../../net/onlineGames';
import { Segmented } from '../../ui/Buttons';
import { styles } from '../../ui/hub/styles';
import { t } from '../../ui/i18n';
import { BOARD_HINT, HandicapSettings } from './hub/parts';
import { suggestedStartText } from './onlineText';
import { loadGoProfile } from './prefs';
import type { GoLoad } from './online/lobby';

const SIZES = [9, 13, 19] as const;

/** A member's Go rating from the last load of Go's games, or null when they have none yet. */
function ratingIn(load: AskOptionsProps['load'], id: string): number | null {
  const players = (load as GoLoad | undefined)?.gamePlayers ?? [];
  return players.find((x) => x.id === id)?.rating ?? null;
}

/**
 * Go's own choices when asking someone to play: the board, and the stones. Against someone with a rating, the
 * side and the stones start from what the two ratings suggest, as the player can then change.
 */
export function GoAskOptions(p: AskOptionsProps) {
  const size = (SIZES.find((s) => s === p.value.size) ?? 9) as BoardSize;
  const handicap = p.value.handicap ?? 0;
  const mine = ratingIn(p.load, p.me) ?? loadGoProfile().rating;
  const theirs = p.invited ? ratingIn(p.load, p.invited) : null;
  const fit = theirs === null ? null : handicapFor(mine, theirs, size);
  const { onChange, onSide } = p;
  const black = fit?.black;
  const stones = fit?.handicap ?? 0;
  // Each board size starts from the suggestion for it.
  useEffect(() => {
    if (black === undefined) return;
    onSide(black === 'a' ? 0 : 1);
    onChange({ size, handicap: stones });
  }, [size, black, stones, onSide, onChange]);
  return (
    <View style={styles.section}>
      <Text style={styles.label}>{t('Board')}</Text>
      <Segmented<BoardSize>
        value={size}
        onChange={(next) => onChange({ size: next, handicap: Math.min(handicap, maxHandicap(next)) })}
        options={SIZES.map((value) => ({ value, label: `${value}×${value}`, testID: `ask-size-${value}` }))}
      />
      <Text style={styles.hint}>{BOARD_HINT[size]()}</Text>
      {fit && p.invited && (
        <Text style={styles.hint} testID="ask-suggestion">
          {suggestedStartText(fit, p.load?.gamePlayers?.find((x) => x.id === p.invited)?.name ?? t('Opponent'))}
        </Text>
      )}
      <HandicapSettings
        size={size}
        handicap={handicap}
        onHandicap={(n) => onChange({ size, handicap: n })}
        prefix="online"
        valueTestID="ask-handicap"
        titleStyle={styles.disclosureTitle}
      />
    </View>
  );
}
