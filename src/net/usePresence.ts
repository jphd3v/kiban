import { useEffect } from 'react';
import { AppState } from 'react-native';
import type { Family } from './family';

export function usePresence(family: Family | null, game: string | null, enabled = !!game) {
  useEffect(() => {
    if (!family || !enabled) return;
    let away = AppState.currentState === 'background';
    const update = () => {
      if (away) return;
      void family.present(game);
      void family.refresh();
    };
    update();
    const timer = setInterval(update, 5000);
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        away = true;
        void family.present(null);
      } else if (state === 'active') {
        away = false;
        update();
      }
    });
    return () => {
      clearInterval(timer);
      app.remove();
      void family.present(null);
    };
  }, [family, game, enabled]);
}
