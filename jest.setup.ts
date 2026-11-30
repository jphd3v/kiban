/** Stand-ins for the native modules the screens use, so whole screens render under Jest. */

// expo-sqlite's localStorage is native; an in-memory one behaves the same for the app.
jest.mock('expo-sqlite/localStorage/install', () => {
  const items = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, String(v)),
    removeItem: (k: string) => void items.delete(k),
    clear: () => items.clear(),
  };
});

jest.mock('expo-audio', () => ({
  createAudioPlayer: () => ({ play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(async () => {}), remove: jest.fn(), volume: 1 }),
  preload: jest.fn(async () => {}),
  setAudioModeAsync: jest.fn(async () => {}),
}));

jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(async () => {}),
  impactAsync: jest.fn(async () => {}),
  notificationAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

jest.mock('@expo-google-fonts/inter', () => ({
  useFonts: () => [true],
  Inter_400Regular: 0,
  Inter_500Medium: 0,
  Inter_600SemiBold: 0,
  Inter_700Bold: 0,
  Inter_800ExtraBold: 0,
}));

// Notifications are off until a test allows them; nothing has been tapped.
jest.mock('expo-notifications', () => {
  const denied = { status: 'denied', granted: false, canAskAgain: true, expires: 'never' };
  const subscription = () => ({ remove: jest.fn() });
  return {
    AndroidImportance: { HIGH: 4 },
    PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
    setNotificationHandler: jest.fn(),
    setNotificationChannelAsync: jest.fn(async () => null),
    getPermissionsAsync: jest.fn(async () => denied),
    requestPermissionsAsync: jest.fn(async () => denied),
    getDevicePushTokenAsync: jest.fn(async () => ({ type: 'android', data: 'push-address' })),
    addPushTokenListener: jest.fn(subscription),
    getLastNotificationResponseAsync: jest.fn(async () => null),
    clearLastNotificationResponseAsync: jest.fn(async () => {}),
    addNotificationResponseReceivedListener: jest.fn(subscription),
  };
});

// app.config.ts doesn't run under Jest, so the screens see the app as built with every game.
jest.mock('expo-constants', () => {
  const actual = jest.requireActual('expo-constants');
  const games = jest.requireActual('./src/games/ids.json');
  const constants = { ...actual.default, expoConfig: { ...actual.default.expoConfig, extra: { games } } };
  return { __esModule: true, ...actual, default: constants };
});
