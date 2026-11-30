// What `shoutan-push` does, apart from the Deno entry point in index.ts, so Jest runs it with a stand-in
// `fetch`: tells a player about their turn or an invitation in any game, through Firebase Cloud
// Messaging (HTTP v1). The database's `notify_player` says who, which game and what happened; this
// writes it in each phone's language. A turn notification is omitted while the player has the game
// open. Nothing here enters the game.

export type Language = 'en' | 'fi' | 'es' | 'it';
export type Kind = 'turn' | 'invitation';
type Texts = Readonly<Record<Language, string>>;

/** Go's turn notification, kept the same as `TURN_NOTE` and its translations in `src/ui/i18n/` by a test. */
export const TURN_TEXT: Texts = {
  en: 'Your turn: {name} played in your {size}×{size} game',
  fi: 'Sinun vuorosi: {name} pelasi {size}×{size}-pelissänne',
  es: 'Te toca: {name} ha jugado en tu partida de {size}×{size}',
  it: 'Tocca a te: {name} ha giocato nella tua partita {size}×{size}',
};

export const INVITATION_TEXT: Texts = {
  en: '{name} asks you to play a {size}×{size} game',
  fi: '{name} kutsuu sinut {size}×{size}-peliin',
  es: '{name} te invita a una partida de {size}×{size}',
  it: '{name} ti invita a una partita {size}×{size}',
};

/**
 * Each game's notifications, by the game's id. `{name}` is the other player; any other `{key}` comes
 * from the `args` the game's trigger sends. A game without an entry gets no notifications.
 */
export const TEXTS: Readonly<Record<string, Readonly<Record<Kind, Texts>>>> = {
  go: { turn: TURN_TEXT, invitation: INVITATION_TEXT },
  gomoku: {
    turn: {
      en: 'Your turn: {name} played in your Gomoku game',
      fi: 'Sinun vuorosi: {name} pelasi gomokupelissänne',
      es: 'Te toca: {name} ha jugado en tu partida de gomoku',
      it: 'Tocca a te: {name} ha giocato nella tua partita di gomoku',
    },
    invitation: {
      en: '{name} asks you to play Gomoku',
      fi: '{name} kutsuu sinut pelaamaan gomokua',
      es: '{name} te invita a jugar al gomoku',
      it: '{name} ti invita a giocare a gomoku',
    },
  },
  mill: {
    turn: {
      en: 'Your turn: {name} played in your Nine Men’s Morris game',
      fi: 'Sinun vuorosi: {name} pelasi myllypelissänne',
      es: 'Te toca: {name} ha jugado en tu partida de molino',
      it: 'Tocca a te: {name} ha giocato nella tua partita a mulino',
    },
    invitation: {
      en: '{name} asks you to play Nine Men’s Morris',
      fi: '{name} kutsuu sinut pelaamaan myllyä',
      es: '{name} te invita a jugar al molino',
      it: '{name} ti invita a giocare a mulino',
    },
  },
  chess: {
    turn: {
      en: 'Your turn: {name} played in your chess game',
      fi: 'Sinun vuorosi: {name} pelasi shakkipelissänne',
      es: 'Te toca: {name} ha jugado en tu partida de ajedrez',
      it: 'Tocca a te: {name} ha giocato nella tua partita a scacchi',
    },
    invitation: {
      en: '{name} asks you to play chess',
      fi: '{name} kutsuu sinut pelaamaan shakkia',
      es: '{name} te invita a jugar al ajedrez',
      it: '{name} ti invita a giocare a scacchi',
    },
  },
  xiangqi: {
    turn: {
      en: 'Your turn: {name} played in your Chinese chess game',
      fi: 'Sinun vuorosi: {name} pelasi kiinalaisen shakin peliänne',
      es: 'Te toca: {name} ha jugado en tu partida de ajedrez chino',
      it: 'Tocca a te: {name} ha giocato nella tua partita a scacchi cinesi',
    },
    invitation: {
      en: '{name} asks you to play Chinese chess',
      fi: '{name} kutsuu sinut pelaamaan kiinalaista shakkia',
      es: '{name} te invita a jugar al ajedrez chino',
      it: '{name} ti invita a giocare a scacchi cinesi',
    },
  },
  checkers: {
    turn: {
      en: 'Your turn: {name} played in your checkers game',
      fi: 'Sinun vuorosi: {name} pelasi tammipeliänne',
      es: 'Te toca: {name} ha jugado en tu partida de damas',
      it: 'Tocca a te: {name} ha giocato nella tua partita a dama',
    },
    invitation: {
      en: '{name} asks you to play checkers',
      fi: '{name} kutsuu sinut pelaamaan tammea',
      es: '{name} te invita a jugar a las damas',
      it: '{name} ti invita a giocare a dama',
    },
  },
  reversi: {
    turn: {
      en: 'Your turn: {name} played in your Reversi game',
      fi: 'Sinun vuorosi: {name} pelasi reversipeliänne',
      es: 'Te toca: {name} ha jugado en tu partida de reversi',
      it: 'Tocca a te: {name} ha giocato nella tua partita a Reversi',
    },
    invitation: {
      en: '{name} asks you to play Reversi',
      fi: '{name} kutsuu sinut pelaamaan reversiä',
      es: '{name} te invita a jugar al reversi',
      it: '{name} ti invita a giocare a Reversi',
    },
  },
};

/**
 * The games each app holds, by package; Dev and Local builds share their app's games. A phone is told
 * only about a game its app has, so a game it lacks never produces a note that opens nothing. An app
 * missing here gets no notes.
 */
export const APP_GAMES: Readonly<Record<string, readonly string[]>> = {
  'io.github.jphd3v.kiban': ['go', 'gomoku', 'mill', 'chess', 'xiangqi', 'checkers', 'reversi'],
};

function holds(pkg: string, game: string): boolean {
  return (APP_GAMES[pkg.replace(/\.(dev|local)$/, '')] ?? []).includes(game);
}

/** The Android channels the phone made (`src/account/push.ts`). */
const CHANNELS: Readonly<Record<Kind, string>> = { turn: 'turns', invitation: 'invitations' };
/** A player whose phone said this game was open within this long sees the move arrive. */
const PRESENT_FOR_MS = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** What a game's `games` row must still say when the message goes out: pg_net sends after the move commits. */
const STILL: Readonly<Record<Kind, string>> = { turn: 'playing', invitation: 'open' };

export interface PushEnv {
  supabaseUrl: string;
  /** A secret or service-role key: the function reads players and devices past row-level security. */
  serviceKey: string;
  /** The shared schema; a game's is `<schema>_<game>`. */
  schema: string;
  /** What the database sends in `x-push-secret`. */
  pushSecret: string;
  /** The Firebase service account's JSON key. */
  fcmKey: string;
}

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri: string;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** A game's notification in `language` (English when the game lacks it), with `{name}` and the args filled in. */
export function noteText(game: string, kind: Kind, language: string, name: string, args: Record<string, unknown>): string {
  const texts = TEXTS[game][kind];
  const text = texts[language as Language] ?? texts.en;
  return Object.entries(args).reduce((t, [k, v]) => t.replaceAll(`{${k}}`, String(v)), text.replaceAll('{name}', name));
}

/** The FCM message for one phone: data only, so the app shows it and a tap hands it the game. */
export function fcmMessage(token: string, text: string, game: string, gameId: string, kind: Kind) {
  return {
    message: {
      token,
      // The tag makes the phone show a game's newer turn in place of an older one still unread;
      // the collapse key does the same for messages FCM still holds for a phone that is offline.
      data: { message: text, body: JSON.stringify({ game, id: gameId }), channelId: CHANNELS[kind], tag: gameId },
      android: { priority: 'HIGH', collapse_key: gameId },
    },
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

interface Note {
  game: string;
  id: string;
  kind: Kind;
  player: string;
  from: string;
  args: Record<string, string | number>;
}

/** The database's request, or null when it is not one. */
function note(body: unknown): Note | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const args = b.args ?? {};
  const ok =
    typeof b.game === 'string' &&
    Object.hasOwn(TEXTS, b.game) &&
    (b.kind === 'turn' || b.kind === 'invitation') &&
    [b.id, b.player, b.from].every((v) => typeof v === 'string' && UUID.test(v)) &&
    typeof args === 'object' &&
    !Array.isArray(args) &&
    Object.values(args as object).every((v) => typeof v === 'string' || typeof v === 'number');
  return ok ? ({ ...b, args } as Note) : null;
}

export async function handle(req: Request, env: PushEnv, fetchFn: Fetch = fetch, now = Date.now()): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!env.pushSecret || req.headers.get('x-push-secret') !== env.pushSecret) return json({ error: 'secret' }, 401);
  const n = note(await req.json().catch(() => null));
  if (!n) return json({ error: 'note' }, 400);

  const sharedDb = rest(env, env.schema, fetchFn);
  const [game] = await rest(env, `${env.schema}_${n.game}`, fetchFn).get<{ status: string; invited: string | null }>(
    `games?id=eq.${n.id}&select=status,invited`,
  );
  if (!game || game.status !== STILL[n.kind]) return json({ skipped: `not ${STILL[n.kind]}` });
  if (n.kind === 'invitation' && game.invited !== n.player) return json({ skipped: 'not invited' });
  const players = await sharedDb.get<{ id: string; name: string; present_in: string | null; last_seen_at: string | null }>(
    `players?id=in.(${n.player},${n.from})&select=id,name,present_in,last_seen_at`,
  );
  const them = players.find((p) => p.id === n.player);
  const name = players.find((p) => p.id === n.from)?.name;
  if (!them || !name) return json({ skipped: 'no players' });
  if (n.kind === 'turn' && them.present_in === n.id && now - Date.parse(them.last_seen_at ?? '') < PRESENT_FOR_MS)
    return json({ skipped: 'present' });
  const devices = await sharedDb.get<{ token: string; language: string; invitations: boolean; package: string }>(
    `devices?player=eq.${n.player}&platform=eq.android&select=token,language,invitations,package`,
  );
  const holding = devices.filter((d) => holds(d.package, n.game));
  const targets = n.kind === 'invitation' ? holding.filter((d) => d.invitations) : holding;
  if (!targets.length) return json({ sent: 0 });

  const account = JSON.parse(env.fcmKey) as ServiceAccount;
  const access = await accessToken(account, fetchFn, now);
  let sent = 0;
  // Kept in the answer, which pg_net stores with the request, and in the function's log.
  const refused: { status: number; answer: string }[] = [];
  for (const d of targets) {
    const text = noteText(n.game, n.kind, d.language, name, n.args);
    const r = await fetchFn(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
      body: JSON.stringify(fcmMessage(d.token, text, n.game, n.id, n.kind)),
    });
    if (r.ok) {
      sent += 1;
      continue;
    }
    const answer = (await r.text()).slice(0, 500);
    if (unregistered(r.status, answer)) await sharedDb.remove(`devices?token=eq.${encodeURIComponent(d.token)}`);
    else {
      refused.push({ status: r.status, answer });
      console.error(`FCM refused a send: ${r.status} ${answer}`);
    }
  }
  return json(refused.length ? { sent, refused } : { sent });
}

/** Whether FCM says the address belongs to no app any more: uninstalled, or the app's data cleared. */
function unregistered(status: number, answer: string): boolean {
  return (status === 404 && answer.includes('UNREGISTERED')) || (status === 400 && answer.includes('registration token'));
}

/** The REST API of the project's database, past row-level security. */
function rest(env: PushEnv, schema: string, fetchFn: Fetch) {
  // A legacy service-role key is a JWT; a newer secret key goes in `apikey` alone.
  const headers: Record<string, string> = { apikey: env.serviceKey, 'accept-profile': schema, 'content-profile': schema };
  if (env.serviceKey.startsWith('eyJ')) headers.authorization = `Bearer ${env.serviceKey}`;
  const url = (path: string) => `${env.supabaseUrl}/rest/v1/${path}`;
  return {
    async get<T>(path: string): Promise<T[]> {
      const r = await fetchFn(url(path), { headers });
      if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
      return (await r.json()) as T[];
    },
    async remove(path: string): Promise<void> {
      await fetchFn(url(path), { method: 'DELETE', headers });
    },
  };
}

const base64url = (bytes: Uint8Array | string) =>
  btoa(typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** A Google OAuth token for sending, from a JWT the service account signs (RS256). */
async function accessToken(account: ServiceAccount, fetchFn: Fetch, now: number): Promise<string> {
  const iat = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: account.token_uri,
      iat,
      exp: iat + 3600,
    }),
  );
  const der = Uint8Array.from(atob(account.private_key.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claims}`)));
  const r = await fetchFn(account.token_uri, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${base64url(signature)}`,
    }).toString(),
  });
  if (!r.ok) throw new Error(`token: ${r.status} ${await r.text()}`);
  return ((await r.json()) as { access_token: string }).access_token;
}
