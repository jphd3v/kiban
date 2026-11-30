import { useState } from 'react';
import { Text, View } from 'react-native';
import type { Level } from '../../../go/rating';
import { Button } from '../../../ui/Buttons';
import { styles } from '../../../ui/hub/styles';
import { t } from '../../../ui/i18n';
import { TextLink } from '../../../ui/Menu';
import { LevelChoice } from '../LevelChoice';

/** A fresh start for the player's rating from a level they choose anew, kept apart until they confirm it. */
export function ChangeLevel(p: { onRestart: (level: Level) => void }) {
  const [restart, setRestart] = useState<Level | null | 'choosing'>(null);
  if (restart === null)
    return <TextLink label={t('Change your level')} icon="refresh" testID="hub-restart-rating" onPress={() => setRestart('choosing')} />;
  return (
    <View style={styles.confirm} testID="hub-restart-confirm">
      <LevelChoice level={restart === 'choosing' ? null : restart} onChoose={setRestart} testID="hub-restart-level" />
      <Text style={styles.confirmText}>{t('Your rating starts again from this level. Your finished games are kept.')}</Text>
      <View style={styles.confirmRow}>
        <Button label={t('Cancel')} testID="hub-restart-cancel" flex onPress={() => setRestart(null)} />
        <Button
          label={t('Start again')}
          variant="primary"
          testID="hub-restart-yes"
          flex
          disabled={restart === 'choosing'}
          onPress={() => {
            if (restart === 'choosing') return;
            p.onRestart(restart);
            setRestart(null);
          }}
        />
      </View>
    </View>
  );
}
