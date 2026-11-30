import { ApiError, Player } from '../api';
import { Family, FamilyBackend } from '../family';

const ME = 'me';

const person = (id: string, fields: Partial<Player> = {}): Player => ({
  id,
  name: id,
  avatar: null,
  ...fields,
});

class FakeBackend implements FamilyBackend {
  me_: Player | null = person(ME, { name: 'John Doe' });
  players_: Player[] = [person(ME, { name: 'John Doe' }), person('other', { name: 'Jane Doe', avatar: '🦉' })];
  touches: (string | null)[] = [];
  avatars: (string | null)[] = [];
  serverAhead = 0;
  async me() {
    return this.me_;
  }
  async players(ids: readonly string[]) {
    return this.players_.filter((p) => ids.includes(p.id));
  }
  async takenAvatars() {
    return this.players_.filter((p) => p.id !== ME && p.avatar).map((p) => p.avatar!);
  }
  async seenPlayers(me: string) {
    return this.players_.filter((p) => p.id !== me);
  }
  async bePresent(game: string | null) {
    this.touches.push(game);
    return new Date(Date.now() + this.serverAhead).toISOString();
  }
  async register(name: string, code: string) {
    if (code !== 'family') throw new ApiError('wrong_family_code', 'wrong_family_code');
    if (name === 'Jane Doe') throw new ApiError('name_taken', 'name_taken');
    this.me_ = person(ME, { name });
  }
  async rename(name: string) {
    this.me_ = { ...this.me_!, name };
  }
  async setMyAvatar(avatar: string | null) {
    this.avatars.push(avatar);
    this.me_ = { ...this.me_!, avatar };
  }
}

const withOther = (family: Family) => family.join(async () => ({ players: ['other'], commit: () => {} }));

const seen = (id: string, agoMs: number): Player => person(id, { last_seen_at: new Date(Date.now() - agoMs).toISOString() });

describe('Family', () => {
  it('loads the player and the names', async () => {
    const family = new Family(new FakeBackend());
    withOther(family);
    expect(family.state().me).toBeUndefined();
    await family.refresh();
    expect(family.state()).toMatchObject({ me: { name: 'John Doe' }, online: true, busy: false, problem: null });
    expect(family.state().nameOf('other')).toBe('Jane Doe');
    expect(family.state().avatarOf('other')).toBe('🦉');
  });

  it('composes a game’s fields onto every member, the player too', async () => {
    const family = new Family(new FakeBackend());
    const rated = (id: string, name: string) => ({ ...person(id, { name }), rating: 1500 });
    family.join(async () => ({
      players: [ME, 'other'],
      gamePlayers: [rated(ME, 'John Doe'), rated('other', 'Jane Doe')],
      commit: () => {},
    }));
    await family.refresh();
    expect(family.state().playerOf('other')).toMatchObject({ name: 'Jane Doe', rating: 1500 });
    // The player's own row keeps the family's latest name and animal, with the game's fields beside them.
    expect(family.state().playerOf(ME)).toMatchObject({ name: 'John Doe', rating: 1500 });
  });

  it('uses the latest family presence alongside a game profile', async () => {
    const api = new FakeBackend();
    api.players_[1] = seen('other', 1000);
    const family = new Family(api);
    family.join(async () => ({
      players: ['other'],
      gamePlayers: [{ ...seen('other', 600_000), rating: 1500 }],
      commit: () => {},
    }));
    await family.refresh();
    expect(family.state().isOnline('other')).toBe(true);
    expect(family.state().playerOf('other')).toMatchObject({ rating: 1500 });
  });

  it('keeps a problem on screen through refreshes until the next action', async () => {
    const api = new FakeBackend();
    api.me_ = null;
    const family = new Family(api);
    await family.refresh();
    expect(await family.register('John Doe', 'guess')).toBe(false);
    expect(family.state().problem).toBe('wrongFamilyCode');
    await family.refresh();
    expect(family.state().problem).toBe('wrongFamilyCode');
    expect(await family.register('Jane Doe', 'family')).toBe(false);
    expect(family.state()).toMatchObject({ problem: 'nameTaken', me: null });
    expect(await family.register('John Doe', 'family')).toBe(true);
    expect(family.state()).toMatchObject({ problem: null, me: { name: 'John Doe' } });
  });

  it('reports this phone’s avatar only when it changed', async () => {
    const api = new FakeBackend();
    const family = new Family(api);
    withOther(family);
    await family.refresh();
    expect(family.state().avatarOf('other')).toBe('🦉');
    await family.reportAvatar(null);
    await family.reportAvatar('🦊');
    await family.reportAvatar('🦊');
    expect(api.avatars).toEqual(['🦊']);
    expect(family.state().avatarOf(ME)).toBe('🦊');
    await family.reportAvatar(null);
    expect(api.avatars).toEqual(['🦊', null]);
    expect(family.state().busy).toBe(false);
  });

  it('lists a member who has not been seen yet, after those who have', async () => {
    const api = new FakeBackend();
    api.players_.push(person('new'), seen('a', 600_000));
    const family = new Family(api);
    await family.refresh();
    const ids = family.state().people.map((p) => p.id);
    expect(ids[0]).toBe('a');
    expect(ids).toContain('new');
    expect(family.state().isOnline('new')).toBe(false);
  });

  it('lists the others seen with Play online open, the latest first, and who is online now', async () => {
    const api = new FakeBackend();
    api.players_.push(seen('a', 600_000), seen('b', 5_000));
    const family = new Family(api);
    await family.refresh();
    const s = family.state();
    expect(s.people.map((p) => p.id)).toEqual(['b', 'a', 'other']);
    expect(s.isOnline('b')).toBe(true);
    expect(s.isOnline('a')).toBe(false);
  });

  it('judges online by the server’s clock when the phone’s is wrong', async () => {
    const api = new FakeBackend();
    api.serverAhead = -3_600_000;
    api.players_.push(seen('b', 3_600_000 + 5_000));
    const family = new Family(api);
    await family.refresh();
    expect(family.state().isOnline('b')).toBe(false);
    await family.present(null);
    expect(family.state().isOnline('b')).toBe(true);
  });

  it('says it is present at most every 20 seconds, and only once the family knows it', async () => {
    const api = new FakeBackend();
    const family = new Family(api);
    await family.present(null);
    expect(api.touches).toEqual([]);
    await family.refresh();
    await family.present(null);
    await family.present(null);
    expect(api.touches).toEqual([null]);
  });

  it('says at once which game is on screen when it changes', async () => {
    const api = new FakeBackend();
    const family = new Family(api);
    await family.refresh();
    await family.present(null);
    await family.present('g1');
    await family.present('g1');
    await family.present(null);
    expect(api.touches).toEqual([null, 'g1', null]);
  });
});
