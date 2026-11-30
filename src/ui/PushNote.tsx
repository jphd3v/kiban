import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from './Buttons';
import { t } from './i18n';
import { styles } from './hub/styles';
import { loadPushNote, savePushNote } from './prefs';

/** The phone's notifications as Play online shows them: allowed, not allowed, or refused for good. */
export interface PushNoteControl {
  permission: 'on' | 'off' | 'blocked' | null;
  onTurnOn: () => void;
}

/**
 * Play online's note while notifications are off: what they are for, and Turn on (or the phone's settings,
 * once Android won't ask again), until the player answers Not now. Every game shows the same note.
 */
export function PushNote({ push }: { push: PushNoteControl }) {
  const [shown, setShown] = useState(loadPushNote);
  if (!shown || !push.permission || push.permission === 'on') return null;
  const blocked = push.permission === 'blocked';
  return (
    <View style={styles.confirm} testID="push-note">
      <Text style={styles.confirmText}>
        {blocked
          ? t('Notifications are off for this app. Turn them on in the phone’s settings to hear when it’s your turn.')
          : t('Get a notification when it’s your turn, even with the app closed.')}
      </Text>
      <View style={styles.confirmRow}>
        <Button
          label={t('Not now')}
          testID="push-later"
          flex
          onPress={() => {
            savePushNote(false);
            setShown(false);
          }}
        />
        <Button label={blocked ? t('Open settings') : t('Turn on')} variant="primary" testID="push-on" flex onPress={push.onTurnOn} />
      </View>
    </View>
  );
}
