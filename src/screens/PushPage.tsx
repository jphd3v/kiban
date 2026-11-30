import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../ui/Buttons';
import { t } from '../ui/i18n';
import { styles } from '../ui/hub/styles';
import { colors } from '../ui/theme';

/**
 * Asked once, as the player joins the family: notifications, before Android's own question. Android asks only a
 * couple of times before refusing for good, so it asks only after the player chose Turn on here.
 */
export function PushPage({ onAnswer }: { onAnswer: (turnOn: boolean) => void }) {
  return (
    <Modal visible animationType="fade" transparent={false} onRequestClose={() => onAnswer(false)}>
      <SafeAreaView style={[styles.screen, page.screen]} testID="push-page">
        <View style={page.body}>
          <Ionicons name="notifications-outline" size={64} color={colors.accent} />
          <Text style={styles.appTitle} accessibilityRole="header">
            {t('Notifications')}
          </Text>
          <Text style={[styles.hint, page.text]}>
            {t('Get a notification when it’s your turn or someone asks you to play, even with the app closed.')}
          </Text>
        </View>
        <View style={page.buttons}>
          <Button label={t('Turn on')} icon="notifications" variant="primary" testID="push-page-on" onPress={() => onAnswer(true)} />
          <Button label={t('Not now')} testID="push-page-later" onPress={() => onAnswer(false)} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const page = {
  screen: { padding: 24, justifyContent: 'space-between' as const },
  body: { flex: 1, alignItems: 'center' as const, justifyContent: 'center' as const, gap: 16 },
  text: { textAlign: 'center' as const, fontSize: 16, lineHeight: 24 },
  buttons: { gap: 12 },
};
