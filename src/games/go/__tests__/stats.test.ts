import { FinishedGame, readFinished } from '../../../go/finished';
import { readable } from '../../../go/__tests__/records';
import { goStats, statOfGo } from '../stats';

const golden = (file: string) => readFinished(readable().find(([f]) => f === `v1/${file}.json`)![1]) as FinishedGame;

beforeEach(() => localStorage.clear());

describe('Go games as Stats reads them', () => {
  it('reads a game against the bot from the owner’s side', () => {
    const g = golden('bot-9-scored');
    const stat = statOfGo(g);
    expect(stat).toMatchObject({
      game: 'go',
      id: g.id,
      mode: 'bot',
      startedAt: g.startedAt,
      endedAt: g.endedAt,
      moves: g.core.moves.length,
      reason: 'score',
    });
    expect(stat.outcome).toBe(g.core.result.winner === g.meta.you ? 'won' : 'lost');
  });

  it('marks a game against the player’s own bot, which Stats lists apart', () => {
    expect(statOfGo(golden('bot-9-own-bot-scored'))).toMatchObject({ mode: 'bot', ownBot: true });
    expect(statOfGo(golden('bot-9-scored'))).not.toHaveProperty('ownBot');
  });

  it('credits no one face to face, and names the other member online', () => {
    expect(statOfGo(golden('face-to-face-13-half-point')).outcome).toBeNull();
    const online = golden('online-19-scored');
    expect(statOfGo(online)).toMatchObject({ mode: 'online', opponent: online.meta.opponent });
  });

  it('loads the games kept on the phone', async () => {
    const g = golden('bot-13-handicap-3-resign');
    localStorage.setItem('go.finishedGames', JSON.stringify([{ game: g, uploaded: false }]));
    expect((await goStats()).games.map((s) => s.id)).toEqual([g.id]);
  });
});
