import { loadIdentity, saveIdentity } from '../../../ui/prefs';
import { loadGoProfile, loadProfile, saveGoProfile } from '../prefs';

const KEY = 'go.profile';
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown>;

beforeEach(() => localStorage.clear());

describe('the stored profile', () => {
  it('reads a profile an earlier version wrote, as identity and as Go progress', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ name: ' Mia ', avatar: '🐱', level: 'club', rating: 1234, games: 7, ratingSince: '2026-01-01T00:00:00.000Z' }),
    );
    expect(loadIdentity()).toEqual({ name: 'Mia', avatar: '🐱' });
    expect(loadGoProfile()).toMatchObject({ level: 'club', rating: 1234, games: 7, ratingSince: '2026-01-01T00:00:00.000Z' });
    expect(loadProfile()).toMatchObject({ name: 'Mia', level: 'club' });
  });

  it('writes each part without losing the other, or fields it does not know', () => {
    localStorage.setItem(KEY, JSON.stringify({ name: 'Mia', level: 'club', rating: 1234, games: 7, chess: { rating: 900 } }));
    saveGoProfile({ level: 'dan', rating: 1300, games: 8 });
    saveIdentity({ name: 'Mia B' });
    expect(stored()).toEqual({ name: 'Mia B', level: 'dan', rating: 1300, games: 8, chess: { rating: 900 } });
  });

  it('keeps the name when Go progress is unreadable', () => {
    localStorage.setItem(KEY, JSON.stringify({ name: 'Mia', level: 'nonsense' }));
    expect(loadIdentity()).toEqual({ name: 'Mia' });
    expect(loadGoProfile().level).toBe('never');
  });
});
