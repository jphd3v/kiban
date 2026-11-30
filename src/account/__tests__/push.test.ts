import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { askNotifications } from '../push';

it('creates separate channels for turns and invitations before registering the phone', async () => {
  const original = Platform.OS;
  Platform.OS = 'android';
  const saveDevice = jest.fn();
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: true, canAskAgain: true } as never);
  jest.mocked(Notifications.setNotificationChannelAsync).mockClear();
  try {
    await askNotifications({ saveDevice });
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith('turns', expect.anything());
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith('invitations', expect.anything());
    expect(saveDevice).toHaveBeenCalledTimes(1);
  } finally {
    Platform.OS = original;
  }
});
