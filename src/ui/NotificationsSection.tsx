import { Text } from 'react-native';
import type { PushPermission } from '../account/push';
import { Button } from './Buttons';
import { t } from './i18n';
import { Section } from './OptionsSheet';
import { colors, fonts } from './theme';

/**
 * The Settings page's Notifications: whether they are allowed on this phone, and Turn on while they are not
 * (Android's question, or its settings once it won't ask again). Always there, whatever Not now answered earlier.
 */
export function NotificationsSection({ push }: { push: { permission: PushPermission | null; turnOn: () => Promise<void> } }) {
  if (!push.permission) return null;
  const { permission } = push;
  return (
    <Section icon="notifications-outline" title={t('Notifications')}>
      <Text style={{ fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.textMuted }} testID="notifications-status">
        {permission === 'on'
          ? t('Notifications are on.')
          : permission === 'off'
            ? t('Notifications are off.')
            : t('Notifications are off for this app. Turn them on in the phone’s settings to hear when it’s your turn.')}
      </Text>
      {permission !== 'on' && (
        <Button
          label={permission === 'blocked' ? t('Open settings') : t('Turn on')}
          icon={permission === 'blocked' ? 'settings-outline' : 'notifications'}
          testID="notifications-turn-on"
          onPress={() => void push.turnOn()}
        />
      )}
    </Section>
  );
}
