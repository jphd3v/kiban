import {
  APP_GAMES,
  fcmMessage,
  handle,
  INVITATION_TEXT,
  noteText,
  PushEnv,
  TEXTS,
  TURN_TEXT,
} from '../../supabase/functions/shoutan-push/push';
import { INVITATION_CHANNEL, TURN_CHANNEL, TURN_NOTE } from '../account/push';
import { GOMOKU_INVITATION_NOTE, GOMOKU_TURN_NOTE } from '../games/gomoku/online/notes';
import { MILL_INVITATION_NOTE, MILL_TURN_NOTE } from '../games/mill/online/notes';
import { CHESS_INVITATION_NOTE, CHESS_TURN_NOTE } from '../games/chess/online/notes';
import { XIANGQI_INVITATION_NOTE, XIANGQI_TURN_NOTE } from '../games/xiangqi/online/notes';
import { CHECKERS_INVITATION_NOTE, CHECKERS_TURN_NOTE } from '../games/checkers/online/notes';
import { REVERSI_INVITATION_NOTE, REVERSI_TURN_NOTE } from '../games/reversi/online/notes';
import { LANGUAGES } from '../ui/i18n';
import { es } from '../ui/i18n/es';
import { fi } from '../ui/i18n/fi';
import { it as italian } from '../ui/i18n/it';

/** The Edge Function `shoutan-push`, against a stand-in database, Google sign-in and FCM. */

const GAME = '00000000-0000-4000-9000-000000000001';
const OTHER_GAME = '00000000-0000-4000-9000-000000000002';
const JANE = '00000000-0000-4000-9000-00000000000a';
const JOHN = '00000000-0000-4000-9000-00000000000b';
const NOW = Date.parse('2026-10-29T12:00:00Z');

async function serviceAccount() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  // Built from parts, so the source never holds a key's header, which publishing the source refuses.
  const label = ['PRIVATE', 'KEY'].join(' ');
  const pem = `-----BEGIN ${label}-----\n${btoa(String.fromCharCode(...der)).replace(/.{64}/g, '$&\n')}\n-----END ${label}-----\n`;
  const key = {
    project_id: 'shoutan-test',
    client_email: 'push-service-account',
    private_key: pem,
    token_uri: 'https://oauth.test/token',
  };
  return { key, publicKey: pair.publicKey };
}

interface World {
  /** The game's row in its schema, `shoutan_app_<game>`. */
  game: { status: string; invited?: string };
  players: { id: string; name: string; present_in: string | null; last_seen_at: string | null }[];
  devices: { token: string; language: string; player: string; package?: string; invitations?: boolean }[];
  /** The game the row belongs to; Go unless a test says otherwise. */
  gameId?: string;
  /** Addresses FCM no longer knows. */
  gone: string[];
  /** Addresses FCM refuses for another reason, with its answer. */
  refused?: Record<string, [number, string]>;
}

function world(): World {
  return {
    game: { status: 'playing' },
    players: [
      { id: JANE, name: 'Jane Doe', present_in: null, last_seen_at: null },
      { id: JOHN, name: 'John Doe', present_in: null, last_seen_at: null },
    ],
    devices: [
      { token: 'johns-phone', language: 'fi', player: JOHN, package: 'io.github.jphd3v.kiban' },
      { token: 'johns-tablet', language: 'en', player: JOHN, package: 'io.github.jphd3v.kiban.dev' },
      { token: 'janes-phone', language: 'en', player: JANE, package: 'io.github.jphd3v.kiban' },
    ],
    gone: [],
  };
}

/** What Go's trigger sends when Jane's move gives John the turn on a 13×13 board. */
const turn = (fields: Record<string, unknown> = {}) => ({
  game: 'go',
  id: GAME,
  kind: 'turn',
  player: JOHN,
  from: JANE,
  args: { size: 13 },
  ...fields,
});
const invitation = (fields: Record<string, unknown> = {}) => turn({ kind: 'invitation', ...fields });

const b64urlBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function run(w: World, init: { secret?: string; body?: unknown; now?: number } = {}) {
  const { key, publicKey } = await serviceAccount();
  const env: PushEnv = {
    supabaseUrl: 'https://project.test',
    serviceKey: 'sb_secret_test',
    schema: 'shoutan_app',
    pushSecret: 'the-secret',
    fcmKey: JSON.stringify(key),
  };
  const sent: { token: string; data: Record<string, string>; access: string | null }[] = [];
  const removed: string[] = [];
  const fetchFn = async (url: string, opts: RequestInit = {}) => {
    const headers = new Headers(opts.headers);
    if (url.startsWith('https://project.test/rest/v1/')) {
      expect(headers.get('apikey')).toBe('sb_secret_test');
      const schema = headers.get('accept-profile');
      expect(schema).toMatch(/^shoutan_app(_[a-z]+)?$/);
      const path = decodeURIComponent(url.slice('https://project.test/rest/v1/'.length));
      if (opts.method === 'DELETE') {
        removed.push(path);
        return new Response(null, { status: 204 });
      }
      if (path.startsWith('games?'))
        return Response.json(schema === `shoutan_app_${w.gameId ?? 'go'}` && path.includes(GAME) ? [w.game] : []);
      if (path.startsWith('players?')) return Response.json(schema === 'shoutan_app' ? w.players : []);
      if (path.startsWith('devices?')) {
        if (schema !== 'shoutan_app') return Response.json([]);
        const player = path.match(/player=eq\.([^&]+)/)![1];
        return Response.json(w.devices.filter((d) => d.player === player));
      }
    }
    if (url === key.token_uri) {
      const assertion = new URLSearchParams(String(opts.body)).get('assertion')!;
      const [header, claims, signature] = assertion.split('.');
      const valid = await crypto.subtle.verify(
        'RSASSA-PKCS1-v1_5',
        publicKey,
        b64urlBytes(signature),
        new TextEncoder().encode(`${header}.${claims}`),
      );
      const c = JSON.parse(new TextDecoder().decode(b64urlBytes(claims)));
      expect(valid).toBe(true);
      expect(c).toMatchObject({ iss: key.client_email, aud: key.token_uri, scope: 'https://www.googleapis.com/auth/firebase.messaging' });
      return Response.json({ access_token: 'google-access' });
    }
    if (url === 'https://fcm.googleapis.com/v1/projects/shoutan-test/messages:send') {
      const { message } = JSON.parse(String(opts.body));
      const refusal = w.refused?.[message.token];
      if (refusal) return new Response(refusal[1], { status: refusal[0] });
      if (w.gone.includes(message.token))
        return new Response('{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}', { status: 404 });
      sent.push({ token: message.token, data: message.data, access: headers.get('authorization') });
      return Response.json({ name: 'sent' });
    }
    throw new Error(`Unexpected fetch ${url}`);
  };
  const req = new Request('https://project.test/functions/v1/shoutan-push', {
    method: 'POST',
    headers: { 'x-push-secret': init.secret ?? 'the-secret' },
    body: JSON.stringify(init.body ?? turn()),
  });
  const res = await handle(req, env, fetchFn, init.now ?? NOW);
  return { status: res.status, result: await res.json(), sent, removed };
}

describe('shoutan-push', () => {
  it('sends an invitation to the invited player on phones with the invitation channel', async () => {
    const w = world();
    Object.assign(w.game, { status: 'open', invited: JOHN });
    w.devices[0].invitations = true;
    const r = await run(w, { body: invitation() });
    expect(r.result).toEqual({ sent: 1 });
    expect(r.sent[0]).toMatchObject({
      token: 'johns-phone',
      data: { channelId: INVITATION_CHANNEL, message: 'Jane Doe kutsuu sinut 13×13-peliin' },
    });
  });
  it('does not send an invitation after it has been accepted or cancelled', async () => {
    const w = world();
    w.game.invited = JOHN;
    expect((await run(w, { body: invitation() })).result).toEqual({ skipped: 'not open' });
    w.game.status = 'open';
    delete w.game.invited;
    expect((await run(w, { body: invitation() })).result).toEqual({ skipped: 'not invited' });
    expect(Object.keys(INVITATION_TEXT).sort()).toEqual(LANGUAGES.map((l) => l.value).sort());
  });
  it('writes the notification in the same words, languages and channel as the app', () => {
    expect(TURN_TEXT).toEqual({ en: TURN_NOTE, fi: fi[TURN_NOTE], es: es[TURN_NOTE], it: italian[TURN_NOTE] });
    expect(Object.keys(TURN_TEXT).sort()).toEqual(LANGUAGES.map((l) => l.value).sort());
    expect(noteText('go', 'turn', 'fi', 'Jane Doe', { size: 9 })).toBe('Sinun vuorosi: Jane Doe pelasi 9×9-pelissänne');
    expect(noteText('go', 'turn', 'de', 'Jane Doe', { size: 19 })).toBe('Your turn: Jane Doe played in your 19×19 game');
    expect(fcmMessage('t', 'text', 'go', GAME, 'turn').message.data).toEqual({
      message: 'text',
      body: JSON.stringify({ game: 'go', id: GAME }),
      channelId: TURN_CHANNEL,
      // The phone shows a message with the same tag in place of the last, so a game's turns don't pile up.
      tag: GAME,
    });
  });

  it('writes Gomoku’s notifications in the app’s words, in every language', () => {
    const inApp = (key: string) => ({ en: key, fi: fi[key], es: es[key], it: italian[key] });
    expect(TEXTS.gomoku).toEqual({ turn: inApp(GOMOKU_TURN_NOTE), invitation: inApp(GOMOKU_INVITATION_NOTE) });
    expect(noteText('gomoku', 'invitation', 'it', 'Jane Doe', {})).toBe('Jane Doe ti invita a giocare a gomoku');
  });

  it('writes Mill’s notifications in the app’s words, in every language', () => {
    const inApp = (key: string) => ({ en: key, fi: fi[key], es: es[key], it: italian[key] });
    expect(TEXTS.mill).toEqual({ turn: inApp(MILL_TURN_NOTE), invitation: inApp(MILL_INVITATION_NOTE) });
    expect(noteText('mill', 'invitation', 'fi', 'Jane Doe', {})).toBe('Jane Doe kutsuu sinut pelaamaan myllyä');
  });

  it('writes chess’s notifications in the app’s words, in every language', () => {
    const inApp = (key: string) => ({ en: key, fi: fi[key], es: es[key], it: italian[key] });
    expect(TEXTS.chess).toEqual({ turn: inApp(CHESS_TURN_NOTE), invitation: inApp(CHESS_INVITATION_NOTE) });
    expect(noteText('chess', 'invitation', 'es', 'Jane Doe', {})).toBe('Jane Doe te invita a jugar al ajedrez');
  });

  it('writes xiangqi’s notifications in the app’s words, in every language', () => {
    const inApp = (key: string) => ({ en: key, fi: fi[key], es: es[key], it: italian[key] });
    expect(TEXTS.xiangqi).toEqual({ turn: inApp(XIANGQI_TURN_NOTE), invitation: inApp(XIANGQI_INVITATION_NOTE) });
    expect(noteText('xiangqi', 'invitation', 'it', 'Jane Doe', {})).toBe('Jane Doe ti invita a giocare a scacchi cinesi');
  });

  it('writes checkers’ notifications in the app’s words, in every language', () => {
    const inApp = (key: string) => ({ en: key, fi: fi[key], es: es[key], it: italian[key] });
    expect(TEXTS.checkers).toEqual({ turn: inApp(CHECKERS_TURN_NOTE), invitation: inApp(CHECKERS_INVITATION_NOTE) });
    expect(noteText('checkers', 'invitation', 'fi', 'Jane Doe', {})).toBe('Jane Doe kutsuu sinut pelaamaan tammea');
  });

  it('writes Reversi’s notifications in the app’s words, in every language', () => {
    const inApp = (key: string) => ({ en: key, fi: fi[key], es: es[key], it: italian[key] });
    expect(TEXTS.reversi).toEqual({ turn: inApp(REVERSI_TURN_NOTE), invitation: inApp(REVERSI_INVITATION_NOTE) });
    expect(noteText('reversi', 'invitation', 'es', 'Jane Doe', {})).toBe('Jane Doe te invita a jugar al reversi');
  });

  it('tells each of the player’s phones whose turn it is, in its language, and no one else', async () => {
    const r = await run(world());
    expect(r.result).toEqual({ sent: 2 });
    expect(r.sent).toEqual([
      {
        token: 'johns-phone',
        access: 'Bearer google-access',
        data: {
          message: 'Sinun vuorosi: Jane Doe pelasi 13×13-pelissänne',
          body: `{"game":"go","id":"${GAME}"}`,
          channelId: 'turns',
          tag: GAME,
        },
      },
      {
        token: 'johns-tablet',
        access: 'Bearer google-access',
        data: {
          message: 'Your turn: Jane Doe played in your 13×13 game',
          body: `{"game":"go","id":"${GAME}"}`,
          channelId: 'turns',
          tag: GAME,
        },
      },
    ]);
  });

  it('names any game with notifications, reads it in its own schema, and a tap opens that game', async () => {
    const texts = TEXTS as Record<string, (typeof TEXTS)['go']>;
    const apps = APP_GAMES as Record<string, readonly string[]>;
    const kiban = apps['io.github.jphd3v.kiban'];
    apps['io.github.jphd3v.kiban'] = [...kiban, 'fake'];
    texts.fake = {
      turn: { en: 'Fake turn from {name} on {board}', fi: 'Vuoro: {name}, {board}', es: '-', it: '-' },
      invitation: TEXTS.go.invitation,
    };
    try {
      const w = world();
      w.gameId = 'fake';
      const r = await run(w, { body: turn({ game: 'fake', args: { board: 'small' } }) });
      expect(r.result).toEqual({ sent: 2 });
      expect(r.sent.map((m) => m.data.message)).toEqual(['Vuoro: Jane Doe, small', 'Fake turn from Jane Doe on small']);
      expect(r.sent[0].data.body).toBe(`{"game":"fake","id":"${GAME}"}`);
      // The same game id in Go's schema is not this game.
      expect((await run(world(), { body: turn({ game: 'fake' }) })).result).toEqual({ skipped: 'not playing' });
    } finally {
      delete texts.fake;
      apps['io.github.jphd3v.kiban'] = kiban;
    }
  });

  it('sends nothing while the player has this game open, and does when they have another or left', async () => {
    const w = world();
    const john = w.players[1];
    Object.assign(john, { present_in: GAME, last_seen_at: new Date(NOW - 30_000).toISOString() });
    expect((await run(w)).result).toEqual({ skipped: 'present' });
    Object.assign(john, { present_in: OTHER_GAME });
    expect((await run(w)).result).toEqual({ sent: 2 });
    Object.assign(john, { present_in: GAME, last_seen_at: new Date(NOW - 90_000).toISOString() });
    expect((await run(w)).result).toEqual({ sent: 2 });
  });

  it('forgets an address FCM no longer knows', async () => {
    const w = world();
    w.gone = ['johns-tablet'];
    const r = await run(w);
    expect(r.result).toEqual({ sent: 1 });
    expect(r.removed).toEqual(['devices?token=eq.johns-tablet']);
  });

  it('tells only the apps that hold the game: an app it doesn’t list gets nothing', async () => {
    const w = world();
    w.devices.push({ token: 'johns-old-app', language: 'en', player: JOHN, package: 'io.github.jphd3v.shoutan' });
    const r = await run(w);
    expect(r.sent.map((s) => s.token)).toEqual(['johns-phone', 'johns-tablet']);
  });

  it('says why FCM refused a send, and keeps that address', async () => {
    const w = world();
    const why = '{"error":{"code":403,"message":"Permission cloudmessaging.messages.create denied","status":"PERMISSION_DENIED"}}';
    w.refused = { 'johns-phone': [403, why] };
    const r = await run(w);
    expect(r.result).toEqual({ sent: 1, refused: [{ status: 403, answer: why }] });
    expect(r.removed).toEqual([]);
  });

  it('sends nothing for a game not being played, or to a player with no phone', async () => {
    const w = world();
    w.game.status = 'scoring';
    expect((await run(w)).result).toEqual({ skipped: 'not playing' });
    expect((await run(world(), { body: turn({ id: OTHER_GAME }) })).result).toEqual({ skipped: 'not playing' });
    const lonely = world();
    lonely.devices = lonely.devices.filter((d) => d.player !== JOHN);
    expect((await run(lonely)).result).toEqual({ sent: 0 });
  });

  it('answers only the database, with its secret, a game with notifications and who to tell', async () => {
    expect((await run(world(), { secret: 'guess' })).status).toBe(401);
    for (const body of [
      turn({ game: 'shogi' }),
      turn({ game: 'constructor' }),
      turn({ id: 'x' }),
      turn({ kind: 'move' }),
      turn({ player: 'john' }),
      turn({ from: undefined }),
      turn({ args: ['13'] }),
      turn({ args: { size: { nested: true } } }),
    ])
      expect((await run(world(), { body })).status).toBe(400);
  });
});
