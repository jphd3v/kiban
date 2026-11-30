import { build } from '../../config';
import {
  FINISHED_FORMAT,
  finishedRecord,
  installId,
  keepFinished,
  loadFinished,
  onKept,
  saveSync,
  outcomeOf,
  played,
  takeBackTo,
  type FinishedGame,
  type LocalGame,
} from '../finished';
import { NO_SYNC } from '../history';
import { statOfLocal, statOfOnline } from '../stats';

const you = { name: 'Aino', avatar: 'fox', player: 'p-1', account: 'a-1' };

function local(over: Partial<LocalGame> = {}): LocalGame {
  return {
    id: 'g-1',
    startedAt: '2026-11-22T10:00:00.000Z',
    moveTimes: [0, 4000],
    opponent: 'bot',
    you: 'white',
    seed: 7,
    moves: [{ to: 1 }, { to: 2 }],
    ...over,
  };
}

function record(over: Partial<Parameters<typeof finishedRecord>[0]> = {}): FinishedGame {
  return finishedRecord({
    game: 'mill',
    rules: 1,
    colors: ['white', 'black'],
    saved: local(),
    result: { winner: 'white', reason: 'pieces' },
    final: 'w.b',
    endedAt: '2026-11-22T10:20:00.000Z',
    you,
    ...over,
  });
}

beforeEach(() => localStorage.clear());

describe('finishedRecord', () => {
  it('keeps the whole game against the bot, who played it, when, where and in which app', () => {
    expect(record()).toEqual({
      format: FINISHED_FORMAT,
      id: 'g-1',
      game: 'mill',
      rules: 1,
      mode: 'bot',
      startedAt: '2026-11-22T10:00:00.000Z',
      endedAt: '2026-11-22T10:20:00.000Z',
      utcOffset: -new Date('2026-11-22T10:00:00.000Z').getTimezoneOffset(),
      app: { build: build.build, variant: build.variant, version: build.version, versionCode: build.versionCode },
      install: installId(),
      seats: { white: { kind: 'you', ...you }, black: { kind: 'bot', seed: 7 } },
      you: 'white',
      moves: [{ to: 1 }, { to: 2 }],
      moveTimes: [0, 4000],
      final: 'w.b',
      result: { winner: 'white', reason: 'pieces' },
    });
  });

  it('names the commit the app was built from when it is known, and leaves it out when it is not', () => {
    expect(record().app).not.toHaveProperty('commit');
    build.commit = '0123456789ab';
    try {
      expect(record().app).toEqual({
        build: build.build,
        variant: build.variant,
        version: build.version,
        versionCode: build.versionCode,
        commit: '0123456789ab',
      });
    } finally {
      delete build.commit;
    }
  });

  it('credits no one face to face', () => {
    const r = record({ saved: local({ opponent: 'human' }) });
    expect(r.mode).toBe('face_to_face');
    expect(r.you).toBeNull();
    expect(r.seats).toEqual({ white: { kind: 'person' }, black: { kind: 'person' } });
  });

  it('marks the bot seat when the bot was the player’s own, and only then', () => {
    expect(record({ saved: local({ model: 'own' }) }).seats.black).toEqual({ kind: 'bot', seed: 7, model: 'own' });
    expect(record().seats.black).toEqual({ kind: 'bot', seed: 7 });
  });

  it('keeps whatever else the result says, such as the final count', () => {
    expect(record({ result: { winner: null, reason: 'count', black: 32, white: 32 } }).result).toEqual({
      winner: null,
      reason: 'count',
      black: 32,
      white: 32,
    });
  });

  it('keeps a game left unfinished, with no result', () => {
    const r = record({ result: null });
    expect(r.result).toBeNull();
    expect(outcomeOf(r)).toBe('left');
  });

  it('says when a move was taken back', () => {
    expect(record({ saved: local({ tookBack: true }) })).toMatchObject({ tookBack: true });
    expect(record()).not.toHaveProperty('tookBack');
    const takebacks = [{ from: 1, moves: [{ to: 2 }], times: [4000], at: 9000 }];
    expect(record({ saved: local({ takebacks }) })).toMatchObject({ takebacks });
    const seat = (saved: Partial<LocalGame>) => record({ saved: local(saved) }).seats.black as { model?: string; steady?: boolean };
    expect(seat({ model: 'own', steady: true })).toMatchObject({ model: 'own', steady: true });
    expect(seat({ model: 'own' })).not.toHaveProperty('steady');
    expect(seat({ steady: true })).not.toHaveProperty('steady');
    expect(record()).not.toHaveProperty('takebacks');
  });

  it('leaves out what the phone does not know', () => {
    const r = record({ saved: local({ id: undefined, startedAt: undefined, moveTimes: undefined }), you: {} });
    expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.startedAt).toBeNull();
    expect(r).not.toHaveProperty('moveTimes');
    expect(r.utcOffset).toBe(-new Date('2026-11-22T10:20:00.000Z').getTimezoneOffset());
    expect(r.seats.white).toEqual({ kind: 'you' });
  });
});

describe('installId', () => {
  it('is made once and kept', () => {
    const id = installId();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(installId()).toBe(id);
  });
});

describe('played', () => {
  const fresh = local({ startedAt: undefined, moveTimes: undefined, moves: [] });

  it('marks the start at the first move and the time of every move after it', () => {
    const first = played(fresh, [{ to: 1 }], '2026-11-22T11:00:00.000Z');
    expect(first).toEqual({ ...fresh, moves: [{ to: 1 }], startedAt: '2026-11-22T11:00:00.000Z', moveTimes: [0] });
    const second = played(first, [{ to: 1 }, { to: 2 }], '2026-11-22T11:00:05.500Z');
    expect(second.startedAt).toBe('2026-11-22T11:00:00.000Z');
    expect(second.moveTimes).toEqual([0, 5500]);
  });

  it('keeps the times of the moves left when moves are taken back', () => {
    const three = local({ moves: [{ to: 1 }, { to: 2 }, { to: 3 }], moveTimes: [0, 4000, 9000] });
    expect(played(three, [{ to: 1 }], '2026-11-22T11:00:00.000Z').moveTimes).toEqual([0]);
  });

  it('keeps every takeback with the moves it took off, their times and when it was made', () => {
    const start = '2026-11-22T11:00:00.000Z';
    const three = local({ startedAt: start, moves: [{ to: 1 }, { to: 2 }, { to: 3 }], moveTimes: [0, 4000, 9000] });
    const one = played(three, [{ to: 1 }], '2026-11-22T11:00:20.000Z');
    expect(one.takebacks).toEqual([{ from: 1, moves: [{ to: 2 }, { to: 3 }], times: [4000, 9000], at: 20000 }]);
    const again = played(played(one, [{ to: 1 }, { to: 4 }], '2026-11-22T11:00:30.000Z'), [{ to: 1 }], '2026-11-22T11:00:40.000Z');
    expect(again.takebacks).toHaveLength(2);
    expect(again.takebacks![1]).toEqual({ from: 1, moves: [{ to: 4 }], times: [30000], at: 40000 });
  });

  it('keeps a takeback of a game whose moves were not timed, without times', () => {
    const older = local({ startedAt: undefined, moveTimes: undefined, moves: [{ to: 1 }, { to: 2 }] });
    expect(played(older, [{ to: 1 }]).takebacks).toEqual([{ from: 1, moves: [{ to: 2 }] }]);
  });

  it('keeps no times for a game begun before they were kept', () => {
    const older = local({ startedAt: undefined, moveTimes: undefined, moves: [{ to: 1 }] });
    const next = played(older, [{ to: 1 }, { to: 2 }], '2026-11-22T11:05:00.000Z');
    expect(next.startedAt).toBeUndefined();
    expect(next).not.toHaveProperty('moveTimes');
  });
});

describe('takeBackTo', () => {
  // Black and White take turns, except that Black moved twice after a pass at move 2.
  const toPlay = ['black', 'white', 'black', 'black', 'white'];
  const after = (n: number) => toPlay[n];

  it('against the bot, goes back to before the player’s own last move, the bot’s answer with it', () => {
    expect(takeBackTo([1, 2, 3, 4], after, 'black')).toBe(3);
    expect(takeBackTo([1, 2, 3, 4, 5], after, 'white')).toBe(4);
    expect(takeBackTo([1, 2], after, 'black')).toBe(0);
  });

  it('face to face, takes back the last move', () => {
    expect(takeBackTo([1, 2, 3], after, null)).toBe(2);
  });

  it('has nothing to take back before a move of the player’s', () => {
    expect(takeBackTo([], after, null)).toBeNull();
    expect(takeBackTo([1], after, 'white')).toBeNull();
  });
});

describe('keeping ended games', () => {
  it('keeps each game once, however often its end is seen', () => {
    keepFinished(record());
    keepFinished(record());
    keepFinished(record({ saved: local({ id: 'g-2' }), result: null }));
    expect(loadFinished('mill').map((r) => r.id)).toEqual(['g-1', 'g-2']);
    expect(loadFinished('chess')).toEqual([]);
  });

  it('keeps records it cannot read for a later version, without counting them', () => {
    const newer = { ...record({ saved: local({ id: 'g-9' }) }), format: FINISHED_FORMAT + 1 };
    localStorage.setItem('mill.finished', JSON.stringify([newer, 'junk']));
    keepFinished(record());
    expect(loadFinished('mill').map((r) => r.id)).toEqual(['g-1']);
    expect(JSON.parse(localStorage.getItem('mill.finished') ?? '[]')).toHaveLength(3);
  });

  it('lists the games of the account last signed in and those played signed out, not another account’s', () => {
    keepFinished(record());
    keepFinished(record({ saved: local({ id: 'g-2' }), you: { ...you, account: 'a-2', player: 'a-2' } }));
    keepFinished(record({ saved: local({ id: 'g-3' }), you: { name: 'Aino' } }));
    expect(loadFinished('mill')).toHaveLength(3);
    saveSync({ ...NO_SYNC, holder: 'a-1' });
    expect(loadFinished('mill').map((r) => r.id)).toEqual(['g-1', 'g-3']);
  });

  it('says when a game is kept, once', () => {
    const kept = jest.fn();
    const stop = onKept(kept);
    keepFinished(record());
    keepFinished(record());
    stop();
    keepFinished(record({ saved: local({ id: 'g-2' }) }));
    expect(kept).toHaveBeenCalledTimes(1);
  });
});

describe('outcomeOf', () => {
  it('reads each game from the side of the phone’s player', () => {
    const won = record();
    const lost = record({ saved: local({ you: 'black' }) });
    const drawn = record({ result: { winner: null, reason: 'draw' } });
    const left = record({ result: null });
    const faceToFace = record({ saved: local({ opponent: 'human' }) });
    expect([won, lost, drawn, left, faceToFace].map(outcomeOf)).toEqual(['won', 'lost', 'drawn', 'left', null]);
  });
});

describe('one summary per game', () => {
  it('reads a game kept on the phone', () => {
    expect(statOfLocal(record())).toEqual({
      game: 'mill',
      id: 'g-1',
      mode: 'bot',
      outcome: 'won',
      winner: 'white',
      opponent: null,
      startedAt: '2026-11-22T10:00:00.000Z',
      endedAt: '2026-11-22T10:20:00.000Z',
      playMs: 4000,
      moves: 2,
      reason: 'pieces',
    });
    expect(statOfLocal(record({ saved: local({ moves: [{ to: 1 }, { kind: 'resign' }] }) })).moves).toBe(1);
    expect(statOfLocal(record({ result: null, saved: local({ moveTimes: undefined }) }))).toMatchObject({
      outcome: 'left',
      playMs: null,
      reason: null,
    });
  });

  it('counts no resignation as a move online', () => {
    const resigned = {
      id: 'o-2',
      seat: 'white',
      opponent: 'p-2',
      outcome: 'won',
      endedAt: '2026-11-21T09:00:00Z',
      rules: 1,
      moves: 12,
      result: { winner: 'white', reason: 'resignation' },
    } as const;
    expect(statOfOnline('mill', resigned).moves).toBe(11);
  });

  it('reads a game the server keeps', () => {
    const online = {
      id: 'o-1',
      seat: 'white',
      opponent: 'p-2',
      outcome: 'lost',
      endedAt: '2026-11-21T09:00:00Z',
      rules: 1,
      moves: 40,
      result: { winner: 'black', reason: 'blocked' },
    } as const;
    expect(statOfOnline('mill', online)).toEqual({
      game: 'mill',
      id: 'o-1',
      mode: 'online',
      outcome: 'lost',
      winner: 'black',
      opponent: 'p-2',
      startedAt: null,
      endedAt: '2026-11-21T09:00:00Z',
      playMs: null,
      moves: 40,
      reason: 'blocked',
    });
  });
});
