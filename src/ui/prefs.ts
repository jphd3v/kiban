/** Choices every game shares, remembered on the phone: who the player is, the language, sound and notifications. */
import 'expo-sqlite/localStorage/install';
import { isAvatar } from './avatars';
import { Language, LANGUAGES } from './i18n';

const LANGUAGE_KEY = 'go.language';
const PROFILE_KEY = 'go.profile';
const PUSH_NOTE_KEY = 'go.pushNote';
const PUSH_ASKED_KEY = 'app.pushAsked';
const OPEN_AT_KEY = 'app.openAt';

export function loadFlag(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === 'on';
  } catch {
    return fallback;
  }
}

export function saveFlag(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? 'on' : 'off');
  } catch {
    // Not remembered, but still applies for this session.
  }
}

/** Play online's note that notifications are off, until the player answers Not now. */
export const loadPushNote = () => loadFlag(PUSH_NOTE_KEY, true);
export const savePushNote = (on: boolean) => saveFlag(PUSH_NOTE_KEY, on);

/** Whether the player has answered the question about notifications that comes with joining the family. */
export const loadPushAsked = () => loadFlag(PUSH_ASKED_KEY, false);
export const savePushAsked = () => saveFlag(PUSH_ASKED_KEY, true);

/** Where the app opens: `menu`, or a game's id, which the shell checks against the build. */
export function loadOpenAt(): string {
  try {
    return localStorage.getItem(OPEN_AT_KEY) ?? 'menu';
  } catch {
    return 'menu';
  }
}
export function saveOpenAt(place: string) {
  try {
    localStorage.setItem(OPEN_AT_KEY, place);
  } catch {
    // Not remembered, but still applies for this session.
  }
}

/** The language chosen in Options, or null to follow the phone. */
export function loadLanguage(): Language | null {
  try {
    const v = localStorage.getItem(LANGUAGE_KEY);
    return LANGUAGES.find((l) => l.value === v)?.value ?? null;
  } catch {
    return null;
  }
}
export function saveLanguage(l: Language | null) {
  try {
    if (l) localStorage.setItem(LANGUAGE_KEY, l);
    else localStorage.removeItem(LANGUAGE_KEY);
  } catch {
    // Not remembered, but still applies for this session.
  }
}

/** Who the player is, for every game: kept in the same stored JSON as each game's progress. */
export interface Identity {
  name?: string;
  /** One of `AVATARS`, shown on the player's card; absent until the player picks one. */
  avatar?: string;
}

const IDENTITY_FIELDS = ['name', 'avatar'] as const;

/** The stored profile JSON, holding every game's fields side by side. */
export function storedProfile(): Record<string, unknown> | null {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null') as unknown;
    return p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Writes `fields` of `values` into the stored JSON and keeps every other field as it is, whoever owns it. */
export function writeProfile(fields: readonly string[], values: object) {
  try {
    const next: Record<string, unknown> = { ...storedProfile() };
    for (const f of fields) {
      const v = (values as Record<string, unknown>)[f];
      if (v === undefined) delete next[f];
      else next[f] = v;
    }
    localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
  } catch {
    // Not remembered, but still applies for this session.
  }
}

export function loadIdentity(): Identity {
  const p = storedProfile();
  return {
    ...(typeof p?.name === 'string' && p.name.trim() ? { name: p.name.trim() } : {}),
    ...(isAvatar(p?.avatar) ? { avatar: p.avatar } : {}),
  };
}

export const saveIdentity = (i: Identity) => writeProfile(IDENTITY_FIELDS, i);

/** A random id in the UUID format the server keys games by. It only needs to be unique, not secret. */
export function randomId(): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  hex[12] = '4';
  hex[16] = '89ab'[Math.floor(Math.random() * 4)];
  const h = hex.join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
