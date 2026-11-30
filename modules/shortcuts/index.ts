import { requireOptionalNativeModule } from 'expo';
import { Image, type ImageSourcePropType } from 'react-native';

/** A launcher shortcut that opens a game. */
export interface Shortcut {
  id: string;
  label: string;
  /** The game's artwork, full-bleed for an adaptive icon (432 px, the middle 288 px always shown); else the app's icon. */
  icon?: ImageSourcePropType;
  link: string;
}

interface Native {
  setShortcuts: (s: NativeShortcut[]) => void;
  canPin: () => boolean;
  pin: (s: NativeShortcut) => boolean;
}
type NativeShortcut = Omit<Shortcut, 'icon'> & { icon: string };

/** Null where the module isn't built in: on iOS, in tests, in Expo Go. */
const native = requireOptionalNativeModule<Native>('Shortcuts');

const toNative = (s: Shortcut): NativeShortcut => ({ ...s, icon: s.icon ? (Image.resolveAssetSource(s.icon)?.uri ?? '') : '' });

/** The shortcuts a long press on the app's icon lists. */
export function setShortcuts(shortcuts: Shortcut[]) {
  try {
    native?.setShortcuts(shortcuts.map(toNative));
  } catch {
    // Without shortcuts the app opens as usual.
  }
}

/** The launcher can pin a shortcut to the home screen. */
export const canPinShortcuts = () => native?.canPin() ?? false;

/** Asks the launcher to pin a shortcut; it asks the player first. */
export function pinShortcut(shortcut: Shortcut) {
  try {
    native?.pin(toNative(shortcut));
  } catch {
    // The launcher refused; nothing to undo.
  }
}
