import type { Player } from '../api';
import { Family, FamilyBackend } from '../family';
import { OnlineGames, OnlineLoad, OnlineSource } from '../onlineGames';

const ME: Player = { id: 'me', name: 'John Doe', avatar: null };
const JANE: Player = { id: 'jane', name: 'Jane Doe', avatar: '🦉' };
const ANNA: Player = { id: 'anna', name: 'Anna', avatar: null };

const backend: FamilyBackend = {
  me: async () => ME,
  players: async (ids) => [ME, JANE, ANNA].filter((p) => ids.includes(p.id)),
  seenPlayers: async () => [],
  takenAvatars: async () => [],
  register: async () => {},
  rename: async () => {},
  setMyAvatar: async () => {},
  bePresent: async () => new Date().toISOString(),
};

/** A game's source that counts its loads and lists one row naming `rival`. */
function source(rival: Player, rank: string) {
  const loads: string[] = [];
  const s: OnlineSource & { loads: string[] } = {
    loads,
    load: async (me) => {
      loads.push(me.id);
      const gamePlayers: Player[] = [{ ...rival, rank } as Player];
      return { rows: [`${me.id} v ${rival.id}`], players: [rival.id], gamePlayers, yourMove: 1, invitations: 0 };
    },
  };
  return s;
}

describe('OnlineGames', () => {
  it('loads each game’s online games once per family refresh, and keeps them in each game’s shape', async () => {
    const family = new Family(backend);
    const go = source(JANE, '3k');
    const fake = source(ANNA, 'rook');
    const online = new OnlineGames(family, [
      ['go', go],
      ['fake', fake],
    ]);
    expect(online.loaded('go')).toBeUndefined();
    const stop = online.start();
    await family.refresh();
    await family.refresh();
    expect([go.loads, fake.loads]).toEqual([
      ['me', 'me'],
      ['me', 'me'],
    ]);
    expect((online.loaded('fake') as OnlineLoad & { rows: string[] })?.rows).toEqual(['me v anna']);
    expect(online.loaded('go')?.gamePlayers).toEqual([{ ...JANE, rank: '3k' }]);
    // The family names the players every game's rows name, with what each game added.
    expect(family.state().playerOf('anna')).toEqual({ ...ANNA, rank: 'rook' });
    expect(family.state().nameOf('jane')).toBe('Jane Doe');

    stop();
    await family.refresh();
    expect(go.loads).toHaveLength(2);
  });
});
