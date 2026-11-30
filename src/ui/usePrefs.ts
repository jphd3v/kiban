import { useState } from 'react';
import { haptic, setVibrationOn, vibrationOn } from './haptics';
import { language as currentLanguage, Language, phoneLanguage, setLanguage } from './i18n';
import { loadLanguage, saveLanguage } from './prefs';
import { play, setSoundOn, soundOn } from './sound';

/** A switch the player can turn on or off. */
export interface Choice {
  value: boolean;
  set: (on: boolean) => void;
}

/** The choices every game shares, as Settings shows them. */
export interface AppChoices {
  sound: Choice;
  vibration: Choice;
  /** `followPhone` while no language is chosen; setting null follows the phone again. */
  language: { value: Language; followPhone: boolean; set: (l: Language | null) => void };
}

/** A choice remembered on the phone: changing it saves it, and `reload` reads it back after the choices are forgotten. */
export function usePref<T>(load: () => T, save: (v: T) => void) {
  const [value, setValue] = useState(load);
  return {
    value,
    set: (v: T) => {
      save(v);
      setValue(v);
    },
    reload: () => setValue(load()),
  };
}

/** Sound, vibration and language, remembered on the phone. */
export function useAppChoices(): AppChoices {
  const [sound, setSound] = useState(soundOn());
  const [vibration, setVibration] = useState(vibrationOn());
  // Null follows the phone's language.
  const [chosenLanguage, setChosenLanguage] = useState<Language | null>(() => {
    const saved = loadLanguage();
    if (saved) setLanguage(saved);
    return saved;
  });

  return {
    language: {
      value: currentLanguage(),
      followPhone: !chosenLanguage,
      set: (l) => {
        setLanguage(l ?? phoneLanguage());
        saveLanguage(l);
        setChosenLanguage(l);
      },
    },
    sound: {
      value: sound,
      set: (on) => {
        setSoundOn(on);
        setSound(on);
        if (on) play('stone');
      },
    },
    vibration: {
      value: vibration,
      set: (on) => {
        setVibrationOn(on);
        setVibration(on);
        if (on) void haptic('light');
      },
    },
  };
}
