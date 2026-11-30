import { notifiedGame, parseOutsideGame } from '../outside';

const ID = '00000000-0000-4000-9000-000000000001';

describe('parseOutsideGame', () => {
  it('reads the online game a link names', () => {
    expect(parseOutsideGame(`kiban://go/${ID}`)).toEqual({ game: 'go', id: ID });
    expect(parseOutsideGame(`kiban://go/${ID}/`)).toEqual({ game: 'go', id: ID });
    expect(parseOutsideGame(`kiban://go/${ID.toUpperCase()}`)).toEqual({ game: 'go', id: ID });
    expect(parseOutsideGame(`kiban://chess/${ID}`)).toEqual({ game: 'chess', id: ID });
  });

  it('reads the game a launcher shortcut names, without an online game', () => {
    expect(parseOutsideGame('kiban://go')).toEqual({ game: 'go' });
    expect(parseOutsideGame('kiban://go/')).toEqual({ game: 'go' });
  });

  it("reads only the build's own scheme", () => {
    expect(parseOutsideGame(`shoutan://go/${ID}`, 'shoutan')).toEqual({ game: 'go', id: ID });
    expect(parseOutsideGame(`kiban://go/${ID}`, 'shoutan')).toBeNull();
    expect(parseOutsideGame(`shoutan://go/${ID}`)).toBeNull();
  });

  it('ignores every other link', () => {
    for (const url of [
      null,
      undefined,
      '',
      'kiban://',
      'kiban:///',
      'kiban://go/not-a-game',
      `https://go/${ID}`,
      `kiban://go/${ID}/x`,
      `kiban://Go 1/${ID}`,
    ]) {
      expect(parseOutsideGame(url)).toBeNull();
    }
  });
});

describe('notifiedGame', () => {
  it('reads the online game a notification names', () => {
    expect(notifiedGame({ game: 'go', id: ID })).toEqual({ game: 'go', id: ID });
    expect(notifiedGame({ game: 'go', id: ID.toUpperCase(), other: 1 })).toEqual({ game: 'go', id: ID });
  });

  it('ignores any other notification', () => {
    for (const data of [null, undefined, 'go', {}, { id: ID }, { game: 'Go 1', id: ID }, { game: 'go', id: 'x' }, { game: 'go', id: 7 }]) {
      expect(notifiedGame(data)).toBeNull();
    }
  });
});
