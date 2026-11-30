// Push notifications on the phone: the permission, asked when the player starts or joins an online
// game; the phone's push address, sent to the server on every start; and leaving it on signing out.
// The server (`supabase/functions/shoutan-push`) writes the notification; a tap opens its game (`outside.ts`).
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import type { Api } from '../net/api';
import { language, phrase, t } from '../ui/i18n';

/** Go's turn notification, which `shoutan-push` sends in the phone's language; its translations live there too. */
export const TURN_NOTE = phrase('Your turn: {name} played in your {size}×{size} game');

/** The Android channel `shoutan-push` names, which the player can silence in the phone's settings. */
export const TURN_CHANNEL = 'turns';
export const INVITATION_CHANNEL = 'invitations';

async function makeChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(TURN_CHANNEL, {
    name: t('Your turn in online games'),
    importance: Notifications.AndroidImportance.HIGH,
  });
  await Notifications.setNotificationChannelAsync(INVITATION_CHANNEL, {
    name: t('Invitations to play'),
    importance: Notifications.AndroidImportance.HIGH,
  });
}

/** Notifications allowed; not allowed, but Android may still ask; or refused for good, so only the phone's settings can allow them. */
export type PushPermission = 'on' | 'off' | 'blocked';

async function permission(): Promise<PushPermission> {
  try {
    const p = await Notifications.getPermissionsAsync();
    return p.granted ? 'on' : p.canAskAgain ? 'off' : 'blocked';
  } catch {
    return 'off';
  }
}

/**
 * Whether notifications are allowed, read again whenever the app comes back, since the player may
 * have changed it in the phone's settings; and how to turn them on: ask, or open those settings.
 */
export function usePushPermission(connection: Pick<Api, 'saveDevice'> | null) {
  const [state, setState] = useState<PushPermission | null>(null);
  const refresh = useCallback(() => void permission().then(setState), []);
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);
  const turnOn = useCallback(async () => {
    if ((await permission()) === 'blocked') {
      try {
        await Linking.openSettings();
      } catch {
        // No settings page to open: the note keeps saying where to look.
      }
    } else await askNotifications(connection);
    refresh();
  }, [connection, refresh]);
  const ask = useCallback(async () => {
    await askNotifications(connection);
    refresh();
  }, [connection, refresh]);
  return { permission: state, turnOn, ask };
}

/** Whether notifications may be shown; never asks. */
const allowed = async () => (await permission()) === 'on';

/**
 * Asks to show notifications, unless the player already answered for good. Then sends the address,
 * so the next turn reaches the phone without a restart. Never throws.
 */
export async function askNotifications(connection: Pick<Api, 'saveDevice'> | null): Promise<void> {
  try {
    const now = await Notifications.getPermissionsAsync();
    if (!now.granted) {
      if (!now.canAskAgain) return;
      await makeChannel();
      if (!(await Notifications.requestPermissionsAsync()).granted) return;
    }
    if (connection) await sendAddress(connection);
  } catch {
    // No Firebase settings in this build, or offline: the next start sends the address.
  }
}

/** This phone's push address. Fails in a build without Firebase settings. */
async function address(): Promise<string> {
  return (await Notifications.getDevicePushTokenAsync()).data as string;
}

/**
 * The address last saved, and for whom. Fetching the address makes Android report it as new to every
 * listener, so without this each save would lead to the next.
 */
let saved: { connection: object; token: string; language: string } | null = null;

/** Saves this phone's address, `token` when Android just reported it, unless it was saved already. */
async function sendAddress(connection: Pick<Api, 'saveDevice'>, token?: string) {
  const now = { connection, token: token ?? (await address()), language: language() };
  if (saved && saved.connection === now.connection && saved.token === now.token && saved.language === now.language) return;
  saved = now;
  try {
    await makeChannel();
    await connection.saveDevice({
      token: now.token,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      package: Constants.expoConfig?.android?.package ?? '',
      language: now.language,
    });
  } catch (e) {
    saved = null;
    throw e;
  }
}

/**
 * Sends this phone's push address for the member on every start, when it changes, and when the
 * language does, as long as notifications are allowed. A build without Firebase settings sends nothing.
 */
export function usePushAddress(connection: Pick<Api, 'saveDevice'> | null, member: string | undefined) {
  const lang = language();
  useEffect(() => {
    if (!connection || !member) return;
    const send = (token?: string) =>
      void allowed()
        .then((ok) => (ok ? sendAddress(connection, token) : undefined))
        .catch(() => {});
    send();
    const sub = Notifications.addPushTokenListener(({ data }) => send(String(data)));
    return () => sub.remove();
  }, [connection, member, lang]);
}

/** Stops the server pushing to this phone for the member signing out. Never throws. */
export async function forgetPushAddress(connection: Pick<Api, 'forgetDevice'>): Promise<void> {
  // The address needs no permission, so it is forgotten even after notifications were turned off.
  try {
    await connection.forgetDevice(await address());
  } catch {
    // Offline or no Firebase: the address moves to whoever signs in next on this phone.
  }
}

// A notification arriving while the app is open shows as it would outside it.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});
