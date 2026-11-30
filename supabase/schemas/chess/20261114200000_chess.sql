-- Chess online games (`src/games/chess/rules/rules.ts`): White first; only moves that leave the mover's
-- king safe; castling, en passant and promotion to a queen, rook, bishop or knight; checkmate wins,
-- and stalemate, too little material, a third repetition and fifty moves each without a capture or a
-- pawn move draw, all without a claim. The server is the authority: it keeps the position, checks
-- every move and decides the result, so the events need no hash chain. An event is numbered by `n`; a
-- stale `n` means the phone missed one and must reload.
--
-- Square s is file s % 8 (a–h) and rank s / 8 (1–8): a1 is 0, h1 7, a8 56, h8 63. The board is 64
-- characters, square 0 first: '.' empty, 'PNBRQK' White's pieces, 'pnbrqk' Black's.

create table public.games (
  id uuid primary key default gen_random_uuid(),
  -- `RULES_VERSION` in `src/games/chess/rules/rules.ts`; a newer app may create games under a higher one.
  rules_version int not null check (rules_version >= 1),
  white uuid references shoutan_app.players (id) on delete set null,
  black uuid references shoutan_app.players (id) on delete set null,
  created_by uuid not null references shoutan_app.players (id) on delete cascade,
  -- When set, only this member may join.
  invited uuid references shoutan_app.players (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'playing', 'over')),
  to_play text not null default 'white' check (to_play in ('white', 'black')),
  move_count int not null default 0 check (move_count >= 0),
  board text not null default 'RNBQKBNRPPPPPPPP' || repeat('.', 32) || 'pppppppprnbqkbnr' check (board ~ '^[.PNBRQKpnbrqk]{64}$'),
  -- The castling still allowed, as in FEN: K and Q for White's king and queen side, k and q for Black's.
  castling text not null default 'KQkq' check (castling ~ '^K?Q?k?q?$'),
  -- The square a pawn that just moved two squares passed over.
  en_passant int check (en_passant between 16 and 47),
  -- Half-moves since the last capture or pawn move.
  halfmoves int not null default 0 check (halfmoves >= 0),
  -- {"winner": "white" | "black" | null, "reason": "checkmate" | "resignation" | "stalemate" | "material"
  -- | "repetition" | "fiftyMoves"} once over.
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index games_updated_at_idx on public.games (updated_at desc);

create table public.game_events (
  game_id uuid not null references public.games (id) on delete cascade,
  n int not null check (n >= 1),
  player uuid not null references shoutan_app.players (id) on delete cascade,
  -- {"color", "from", "to", "promotion"?} or {"kind": "resign", "color"}: a `Move` of the rules.
  event jsonb not null,
  -- `positionKey` of the position the move left, for counting repetitions; null after a resignation.
  position text,
  created_at timestamptz not null default now(),
  primary key (game_id, n)
);
create index game_events_position_idx on public.game_events (game_id, position);

alter table public.games enable row level security;
alter table public.game_events enable row level security;
revoke all on public.games, public.game_events from anon, authenticated; -- compatible: new tables no installed app reads
grant select on public.games, public.game_events to authenticated;
create policy games_read on public.games for select to authenticated using (shoutan_app.is_player());
create policy events_read on public.game_events for select to authenticated using (shoutan_app.is_player());

create trigger games_permanent before insert or update or delete on public.games
  for each statement execute function shoutan_app.reject_anonymous();
create trigger game_events_permanent before insert or update or delete on public.game_events
  for each statement execute function shoutan_app.reject_anonymous();
create trigger games_open_limit before insert on public.games
  for each row execute function shoutan_app.limit_open_games('10');
-- Longer than the longest game the fifty-move rule allows (under 9,000 half-moves), so no legal game is cut off.
create trigger game_events_limit before insert on public.game_events
  for each row execute function shoutan_app.limit_game_events('9000');

-- Whether square `s` is attacked by a piece of `by` ('white' or 'black').
create function public.attacked(b text, s int, by text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  w boolean := by = 'white';
  f int := s % 8;
  r int := s / 8;
  pawn text := case when w then 'P' else 'p' end;
  knight text := case when w then 'N' else 'n' end;
  bishop text := case when w then 'B' else 'b' end;
  rook text := case when w then 'R' else 'r' end;
  queen text := case when w then 'Q' else 'q' end;
  king text := case when w then 'K' else 'k' end;
  pr int := case when w then r - 1 else r + 1 end;
  jf int[] := array[1, 2, 2, 1, -1, -2, -2, -1];
  jr int[] := array[2, 1, -1, -2, -2, -1, 1, 2];
  df int[] := array[1, -1, 0, 0, 1, 1, -1, -1];
  dr int[] := array[0, 0, 1, -1, 1, -1, 1, -1];
  i int;
  tf int;
  tr int;
  c text;
begin
  if pr between 0 and 7 then
    if f > 0 and substr(b, pr * 8 + f, 1) = pawn then
      return true;
    end if;
    if f < 7 and substr(b, pr * 8 + f + 2, 1) = pawn then
      return true;
    end if;
  end if;
  for i in 1..8 loop
    tf := f + jf[i];
    tr := r + jr[i];
    if tf between 0 and 7 and tr between 0 and 7 and substr(b, tr * 8 + tf + 1, 1) = knight then
      return true;
    end if;
    tf := f + df[i];
    tr := r + dr[i];
    if tf between 0 and 7 and tr between 0 and 7 and substr(b, tr * 8 + tf + 1, 1) = king then
      return true;
    end if;
  end loop;
  -- Along each line, the first piece met: a rook or queen on a row or column, a bishop or queen on a diagonal.
  for i in 1..8 loop
    tf := f + df[i];
    tr := r + dr[i];
    while tf between 0 and 7 and tr between 0 and 7 loop
      c := substr(b, tr * 8 + tf + 1, 1);
      if c <> '.' then
        if c = queen or (i <= 4 and c = rook) or (i > 4 and c = bishop) then
          return true;
        end if;
        exit;
      end if;
      tf := tf + df[i];
      tr := tr + dr[i];
    end loop;
  end loop;
  return false;
end;
$$;

-- Whether the move from `p_from` to `p_to` follows how the piece there moves, before the king's safety:
-- a pawn's step, double step, capture or en passant, the jumps and slides, and castling with its rights,
-- empty squares and unattacked king squares.
create function public.reaches(b text, p_from int, p_to int, side text, castling text, ep int) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  w boolean := side = 'white';
  piece text := substr(b, p_from + 1, 1);
  kind text := lower(piece);
  dest text := substr(b, p_to + 1, 1);
  df int := p_to % 8 - p_from % 8;
  dr int := p_to / 8 - p_from / 8;
  dir int := case when w then 1 else -1 end;
  them text := case when w then 'black' else 'white' end;
  letter text;
  step int;
  s int;
begin
  if p_from = p_to or (dest <> '.' and (dest ~ '[PNBRQK]') = w) then
    return false;
  end if;
  if kind = 'p' then
    if df = 0 and dr = dir then
      return dest = '.';
    end if;
    if df = 0 and dr = 2 * dir then
      return p_from / 8 = case when w then 1 else 6 end and dest = '.' and substr(b, p_from + 8 * dir + 1, 1) = '.';
    end if;
    return abs(df) = 1 and dr = dir and (dest <> '.' or p_to is not distinct from ep);
  end if;
  if kind = 'n' then
    return (abs(df) = 1 and abs(dr) = 2) or (abs(df) = 2 and abs(dr) = 1);
  end if;
  if kind = 'k' then
    if greatest(abs(df), abs(dr)) = 1 then
      return true;
    end if;
    if dr <> 0 or abs(df) <> 2 or p_from <> (case when w then 4 else 60 end) then
      return false;
    end if;
    letter := case when df > 0 then 'K' else 'Q' end;
    if strpos(castling, (case when w then letter else lower(letter) end)) = 0 then
      return false;
    end if;
    if df > 0 then
      if substr(b, p_from + 2, 1) <> '.' or substr(b, p_from + 3, 1) <> '.' then
        return false;
      end if;
    elsif substr(b, p_from, 1) <> '.' or substr(b, p_from - 1, 1) <> '.' or substr(b, p_from - 2, 1) <> '.' then
      return false;
    end if;
    return not public.attacked(b, p_from, them) and not public.attacked(b, p_from + sign(df)::int, them)
      and not public.attacked(b, p_to, them);
  end if;
  if not ((kind in ('r', 'q') and (df = 0 or dr = 0)) or (kind in ('b', 'q') and abs(df) = abs(dr))) then
    return false;
  end if;
  step := sign(dr)::int * 8 + sign(df)::int;
  s := p_from + step;
  while s <> p_to loop
    if substr(b, s + 1, 1) <> '.' then
      return false;
    end if;
    s := s + step;
  end loop;
  return true;
end;
$$;

-- The board after a move that `reaches` allowed: en passant takes the pawn passed, castling brings the
-- rook beside the king, and a promotion puts the chosen piece on the far row.
create function public.moved(b text, p_from int, p_to int, p_promotion text, ep int) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  piece text := substr(b, p_from + 1, 1);
  w boolean := piece ~ '[PNBRQK]';
  rook_from int;
  rook_to int;
begin
  b := overlay(b placing '.' from p_from + 1 for 1);
  b := overlay(b placing case when p_promotion is null then piece when w then upper(p_promotion) else p_promotion end from p_to + 1 for 1);
  if lower(piece) = 'p' and p_to is not distinct from ep then
    b := overlay(b placing '.' from p_to + (case when w then -8 else 8 end) + 1 for 1);
  end if;
  if lower(piece) = 'k' and abs(p_to - p_from) = 2 then
    rook_from := case when p_to > p_from then p_from + 3 else p_from - 4 end;
    rook_to := case when p_to > p_from then p_from + 1 else p_from - 1 end;
    b := overlay(b placing substr(b, rook_from + 1, 1) from rook_to + 1 for 1);
    b := overlay(b placing '.' from rook_from + 1 for 1);
  end if;
  return b;
end;
$$;

-- Whether `side` may move from `p_from` to `p_to`: the piece moves so, and its own king is safe after.
create function public.legal(b text, p_from int, p_to int, side text, castling text, ep int) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  after text;
begin
  if not public.reaches(b, p_from, p_to, side, castling, ep) then
    return false;
  end if;
  after := public.moved(b, p_from, p_to, null, ep);
  return not public.attacked(after, strpos(after, case side when 'white' then 'K' else 'k' end) - 1,
    case side when 'white' then 'black' else 'white' end);
end;
$$;

-- Whether `side` has any legal move. Castling is left out: when it is legal, so is the king's step
-- toward the rook, so it is never a player's only move.
create function public.has_move(b text, side text, ep int) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  w boolean := side = 'white';
  s int;
  t int;
  c text;
begin
  for s in 0..63 loop
    c := substr(b, s + 1, 1);
    if c <> '.' and (c ~ '[PNBRQK]') = w then
      for t in 0..63 loop
        if public.legal(b, s, t, side, '', ep) then
          return true;
        end if;
      end loop;
    end if;
  end loop;
  return false;
end;
$$;

-- Whether neither side has the pieces to mate: lone kings, one knight or bishop, or one bishop each on
-- squares of one colour.
create function public.insufficient(b text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  minors int[] := '{}';
  s int;
begin
  if b ~ '[PpRrQq]' then
    return false;
  end if;
  for s in 0..63 loop
    if substr(b, s + 1, 1) in ('N', 'n', 'B', 'b') then
      minors := minors || s;
    end if;
  end loop;
  if cardinality(minors) <= 1 then
    return true;
  end if;
  return cardinality(minors) = 2
    and substr(b, minors[1] + 1, 1) || substr(b, minors[2] + 1, 1) in ('Bb', 'bB')
    and (minors[1] % 8 + minors[1] / 8) % 2 = (minors[2] % 8 + minors[2] / 8) % 2;
end;
$$;

-- The rules' `positionKey`: FEN's placement, side, castling and en passant square, the last only when
-- a pawn of the side to move can legally take there.
create function public.position_key(b text, side text, castling text, ep int) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  ranks text[] := '{}';
  line text;
  gap int;
  r int;
  f int;
  c text;
  dir int := case side when 'white' then 1 else -1 end;
  pawn text := case side when 'white' then 'P' else 'p' end;
  ep_name text := '-';
  from_sq int;
begin
  for r in reverse 7..0 loop
    line := '';
    gap := 0;
    for f in 0..7 loop
      c := substr(b, r * 8 + f + 1, 1);
      if c = '.' then
        gap := gap + 1;
      else
        if gap > 0 then
          line := line || gap;
        end if;
        gap := 0;
        line := line || c;
      end if;
    end loop;
    if gap > 0 then
      line := line || gap;
    end if;
    ranks := ranks || line;
  end loop;
  if ep is not null then
    foreach from_sq in array array[ep - 8 * dir - 1, ep - 8 * dir + 1] loop
      if abs(from_sq % 8 - ep % 8) = 1 and substr(b, from_sq + 1, 1) = pawn and public.legal(b, from_sq, ep, side, '', ep) then
        ep_name := chr(97 + ep % 8) || (ep / 8 + 1);
      end if;
    end loop;
  end if;
  return array_to_string(ranks, '/') || ' ' || left(side, 1) || ' ' || coalesce(nullif(castling, ''), '-') || ' ' || ep_name;
end;
$$;

-- A game open to the family, or with `p_invited`, to that member alone; the caller plays `p_color`.
create function public.open_game(p_color text, p_invited uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  game_id uuid;
begin
  if not shoutan_app.is_player() then
    raise exception 'not_a_player' using errcode = '28000';
  end if;
  if p_color is null or p_color not in ('white', 'black') then
    raise exception 'bad_color' using errcode = '22023';
  end if;
  if p_invited is not null and (p_invited = auth.uid() or not shoutan_app.player_exists(p_invited)) then
    raise exception 'bad_player' using errcode = '22023';
  end if;
  insert into public.games (rules_version, white, black, created_by, invited)
  values (
    1,
    case when p_color = 'white' then auth.uid() end,
    case when p_color = 'black' then auth.uid() end,
    auth.uid(),
    p_invited
  )
  returning id into game_id;
  return game_id;
end;
$$;

create function public.join_game(p_game uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  g public.games;
begin
  if not shoutan_app.is_player() then
    raise exception 'not_a_player' using errcode = '28000';
  end if;
  select * into g from public.games where id = p_game for update;
  if g.id is null or g.status <> 'open' then
    raise exception 'game_not_open' using errcode = 'P0002';
  end if;
  if g.created_by = auth.uid() then
    raise exception 'own_game' using errcode = '22023';
  end if;
  if g.invited is not null and g.invited <> auth.uid() then
    raise exception 'not_invited' using errcode = '42501';
  end if;
  update public.games
  set white = coalesce(white, auth.uid()), black = coalesce(black, auth.uid()), status = 'playing', updated_at = now()
  where id = p_game;
end;
$$;

create function public.cancel_game(p_game uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.games where id = p_game and created_by = auth.uid() and status = 'open';
  if not found then
    raise exception 'game_not_open' using errcode = 'P0002';
  end if;
end;
$$;

-- The game `p_game` for the caller's move number `p_n`, locked: the caller sits in it, it is running,
-- and `p_n` is the next event's number.
create function public.game_for_move(p_game uuid, p_n int) returns public.games
language plpgsql security definer set search_path = ''
as $$
declare
  g public.games;
begin
  if not shoutan_app.is_player() then
    raise exception 'not_a_player' using errcode = '28000';
  end if;
  select * into g from public.games where id = p_game for update;
  if g.id is null or g.status <> 'playing' then
    raise exception 'game_not_running' using errcode = 'P0002';
  end if;
  if auth.uid() is distinct from g.white and auth.uid() is distinct from g.black then
    raise exception 'not_your_game' using errcode = '42501';
  end if;
  if p_n is distinct from g.move_count + 1 then
    raise exception 'out_of_sync' using errcode = '40001';
  end if;
  return g;
end;
$$;

-- The caller's move from `p_from` to `p_to`, and `p_promotion` ('q', 'r', 'b' or 'n') for a pawn that
-- reaches the far row. Ends the game in checkmate, or in a draw by stalemate, too little material, a
-- third repetition or the fifty-move rule, judged in that order as the rules on the phone judge them.
create function public.play(p_game uuid, p_n int, p_from int, p_to int, p_promotion text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  g public.games := public.game_for_move(p_game, p_n);
  me text := g.to_play;
  them text := case g.to_play when 'white' then 'black' else 'white' end;
  piece text;
  pawn boolean;
  promoting boolean;
  capture boolean;
  b text;
  rights text;
  ep int;
  half int;
  key text;
  seen int;
  new_result jsonb;
  event jsonb;
begin
  if auth.uid() is distinct from (case g.to_play when 'white' then g.white else g.black end) then
    raise exception 'not_your_turn' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from not between 0 and 63 or p_to not between 0 and 63 then
    raise exception 'bad_square' using errcode = '22023';
  end if;
  piece := substr(g.board, p_from + 1, 1);
  if piece = '.' or (piece ~ '[PNBRQK]') <> (me = 'white') then
    raise exception 'not_yours' using errcode = '22023';
  end if;
  if p_promotion is not null and p_promotion not in ('q', 'r', 'b', 'n') then
    raise exception 'cannot_promote' using errcode = '22023';
  end if;
  if not public.legal(g.board, p_from, p_to, me, g.castling, g.en_passant) then
    raise exception 'illegal' using errcode = '22023';
  end if;
  pawn := lower(piece) = 'p';
  promoting := pawn and p_to / 8 = case me when 'white' then 7 else 0 end;
  if promoting and p_promotion is null then
    raise exception 'promotion_required' using errcode = '22023';
  end if;
  if not promoting and p_promotion is not null then
    raise exception 'cannot_promote' using errcode = '22023';
  end if;
  capture := substr(g.board, p_to + 1, 1) <> '.' or (pawn and p_to is not distinct from g.en_passant);
  b := public.moved(g.board, p_from, p_to, p_promotion, g.en_passant);
  -- A move from or onto a king's or rook's home square ends the castling it guarded.
  rights := g.castling;
  if 4 in (p_from, p_to) then rights := replace(replace(rights, 'K', ''), 'Q', ''); end if;
  if 60 in (p_from, p_to) then rights := replace(replace(rights, 'k', ''), 'q', ''); end if;
  if 7 in (p_from, p_to) then rights := replace(rights, 'K', ''); end if;
  if 0 in (p_from, p_to) then rights := replace(rights, 'Q', ''); end if;
  if 63 in (p_from, p_to) then rights := replace(rights, 'k', ''); end if;
  if 56 in (p_from, p_to) then rights := replace(rights, 'q', ''); end if;
  ep := case when pawn and abs(p_to - p_from) = 16 then (p_from + p_to) / 2 end;
  half := case when pawn or capture then 0 else g.halfmoves + 1 end;
  key := public.position_key(b, them, rights, ep);
  event := jsonb_build_object('color', me, 'from', p_from, 'to', p_to);
  if p_promotion is not null then
    event := event || jsonb_build_object('promotion', p_promotion);
  end if;
  insert into public.game_events (game_id, n, player, event, position) values (p_game, p_n, auth.uid(), event, key);
  -- The start counts as one of the positions, though no event left it.
  select count(*) into seen from public.game_events where game_id = p_game and position = key;
  if key = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -' then
    seen := seen + 1;
  end if;
  new_result := case
    when not public.has_move(b, them, ep) then
      case when public.attacked(b, strpos(b, case them when 'white' then 'K' else 'k' end) - 1, me)
        then jsonb_build_object('winner', me, 'reason', 'checkmate')
        else jsonb_build_object('winner', null, 'reason', 'stalemate')
      end
    when public.insufficient(b) then jsonb_build_object('winner', null, 'reason', 'material')
    when seen >= 3 then jsonb_build_object('winner', null, 'reason', 'repetition')
    when half >= 100 then jsonb_build_object('winner', null, 'reason', 'fiftyMoves')
  end;
  update public.games
  set board = b,
      castling = rights,
      en_passant = ep,
      halfmoves = half,
      move_count = p_n,
      to_play = them,
      status = case when new_result is null then 'playing' else 'over' end,
      result = new_result,
      updated_at = now()
  where id = p_game;
end;
$$;

-- The caller resigns, and the other player wins; either player may, on either turn.
create function public.resign(p_game uuid, p_n int) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  g public.games := public.game_for_move(p_game, p_n);
  color text := case when auth.uid() = g.white then 'white' else 'black' end;
begin
  insert into public.game_events (game_id, n, player, event)
  values (p_game, p_n, auth.uid(), jsonb_build_object('kind', 'resign', 'color', color));
  update public.games
  set move_count = p_n,
      status = 'over',
      result = jsonb_build_object('winner', case color when 'white' then 'black' else 'white' end, 'reason', 'resignation'),
      updated_at = now()
  where id = p_game;
end;
$$;

-- Turn and invitation notifications, through the shared `notify_player`.
create function public.notify_turn() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform shoutan_app.notify_player(
    case new.to_play when 'white' then new.white else new.black end,
    case new.to_play when 'white' then new.black else new.white end,
    'chess', new.id, 'turn', '{}'::jsonb
  );
  return null;
end;
$$;

create function public.notify_invitation() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform shoutan_app.notify_player(new.invited, new.created_by, 'chess', new.id, 'invitation', '{}'::jsonb);
  return null;
end;
$$;

create trigger games_notify_turn after update of move_count on public.games
  for each row when (new.move_count > old.move_count and new.status = 'playing')
  execute function public.notify_turn();
create trigger games_notify_invitation after insert on public.games
  for each row when (new.invited is not null)
  execute function public.notify_invitation();

revoke execute on function public.attacked(text, int, text), public.reaches(text, int, int, text, text, int),
  public.moved(text, int, int, text, int), public.legal(text, int, int, text, text, int), public.has_move(text, text, int),
  public.insufficient(text), public.position_key(text, text, text, int), public.open_game(text, uuid),
  public.join_game(uuid), public.cancel_game(uuid), public.game_for_move(uuid, int), public.play(uuid, int, int, int, text),
  public.resign(uuid, int), public.notify_turn(), public.notify_invitation() from public, anon;
revoke execute on function public.attacked(text, int, text), public.reaches(text, int, int, text, text, int),
  public.moved(text, int, int, text, int), public.legal(text, int, int, text, text, int), public.has_move(text, text, int),
  public.insufficient(text), public.position_key(text, text, text, int), public.game_for_move(uuid, int),
  public.notify_turn(), public.notify_invitation() from authenticated;
grant execute on function public.open_game(text, uuid), public.join_game(uuid), public.cancel_game(uuid),
  public.play(uuid, int, int, int, text), public.resign(uuid, int) to authenticated;

-- Phones follow a game, and the lobby, through changes to its row.
alter publication supabase_realtime add table public.games;
