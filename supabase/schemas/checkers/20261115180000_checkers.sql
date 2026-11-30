-- Checkers online games, English draughts (`src/games/checkers/rules/rules.ts`): Black first. A man
-- steps one square diagonally forward and a king one square either way. Jumping is compulsory, but the
-- player chooses which jump; a jumping piece keeps jumping while it can and jumps each piece once, and
-- a man crowned by a jump stops there. A player with no move, or no piece, loses. A position met a
-- third time since the last capture or man's move is a draw, and so are forty moves each with neither.
-- The server is the authority: it keeps the position, checks every turn and decides the result, so the
-- events need no hash chain. An event is numbered by `n`; a stale `n` means the phone missed one.
--
-- Square s (0–31) is game records' square s + 1: row s / 4 from Black's back row, and within the row
-- from White's left; row 0's squares are in columns 1, 3, 5, 7, the next row's in 0, 2, 4, 6. The board
-- is 32 characters, square 0 first: '.' empty, 'b' and 'B' Black's man and king, 'w' and 'W' White's.

create table public.games (
  id uuid primary key default gen_random_uuid(),
  -- `RULES_VERSION` in `src/games/checkers/rules/rules.ts`; a newer app may create games under a higher one.
  rules_version int not null check (rules_version >= 1),
  black uuid references shoutan_app.players (id) on delete set null,
  white uuid references shoutan_app.players (id) on delete set null,
  created_by uuid not null references shoutan_app.players (id) on delete cascade,
  -- When set, only this member may join.
  invited uuid references shoutan_app.players (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'playing', 'over')),
  to_play text not null default 'black' check (to_play in ('black', 'white')),
  move_count int not null default 0 check (move_count >= 0),
  board text not null default repeat('b', 12) || repeat('.', 8) || repeat('w', 12) check (board ~ '^[.bBwW]{32}$'),
  -- Half-moves since the last capture or man's move.
  quiet int not null default 0 check (quiet >= 0),
  -- The event that made the last capture or man's move, 0 for none: positions before it can't come
  -- again, so repetitions are counted from it.
  fresh_from int not null default 0 check (fresh_from >= 0),
  -- {"winner": "black" | "white" | null, "reason": "captured" | "blocked" | "resignation" |
  -- "repetition" | "moveLimit"} once over.
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index games_updated_at_idx on public.games (updated_at desc);

create table public.game_events (
  game_id uuid not null references public.games (id) on delete cascade,
  n int not null check (n >= 1),
  player uuid not null references shoutan_app.players (id) on delete cascade,
  -- {"color", "path"} or {"kind": "resign", "color"}: a `Move` of the rules.
  event jsonb not null,
  -- `positionKey` of the position the turn left, for counting repetitions; null after a resignation.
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
-- Longer than the longest game the forty-move rule allows: at most 168 man's moves (24 men, 7 rows
-- each) and 23 captures, each after fewer than 80 quiet half-moves, so no legal game is cut off.
create trigger game_events_limit before insert on public.game_events
  for each row execute function shoutan_app.limit_game_events('16000');

-- The square `dist` squares from `s` in direction `d` (1 up-left, 2 up-right, 3 down-left, 4
-- down-right; up is toward row 0), or -1 off the board.
create function public.toward(s int, d int, dist int) returns int
language sql immutable set search_path = ''
as $$
  select case when r between 0 and 7 and c between 0 and 7 then r * 4 + c / 2 else -1 end
  from (
    select s / 4 + (case when d <= 2 then -dist else dist end) as r,
           2 * (s % 4) + (case when (s / 4) % 2 = 0 then 1 else 0 end) + (case when d % 2 = 1 then -dist else dist end) as c
  ) at_square;
$$;

-- The directions a piece moves in: a man only forward, Black's down the board and White's up.
create function public.directions(piece text) returns int[]
language sql immutable set search_path = ''
as $$
  select case piece when 'b' then array[3, 4] when 'w' then array[1, 2] else array[1, 2, 3, 4] end;
$$;

-- Whether `piece` on `s` can jump on, over a piece of the other side not in `taken`, onto an empty square.
create function public.can_jump(b text, s int, piece text, taken int[]) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  d int;
  over int;
  land int;
  victim text;
begin
  foreach d in array public.directions(piece) loop
    over := public.toward(s, d, 1);
    land := public.toward(s, d, 2);
    if land >= 0 and substr(b, land + 1, 1) = '.' and not (over = any(taken)) then
      victim := substr(b, over + 1, 1);
      if victim <> '.' and lower(victim) <> lower(piece) then
        return true;
      end if;
    end if;
  end loop;
  return false;
end;
$$;

-- Whether `side` ('b' or 'w') has a jump anywhere; a piece's own square counts as empty while it jumps.
create function public.has_capture(b text, side text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  s int;
  c text;
begin
  for s in 0..31 loop
    c := substr(b, s + 1, 1);
    if lower(c) = side and public.can_jump(overlay(b placing '.' from s + 1 for 1), s, c, '{}') then
      return true;
    end if;
  end loop;
  return false;
end;
$$;

-- Whether `side` ('b' or 'w') has any move: a jump or a step.
create function public.has_move(b text, side text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  s int;
  d int;
  t int;
  c text;
begin
  for s in 0..31 loop
    c := substr(b, s + 1, 1);
    if lower(c) = side then
      foreach d in array public.directions(c) loop
        t := public.toward(s, d, 1);
        if t >= 0 and substr(b, t + 1, 1) = '.' then
          return true;
        end if;
      end loop;
    end if;
  end loop;
  return public.has_capture(b, side);
end;
$$;

-- The rules' `positionKey`: PDN's FEN, the side to move, then White's and Black's squares, K for a king.
create function public.position_key(b text, side text) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  whites text[] := '{}';
  blacks text[] := '{}';
  s int;
  c text;
begin
  for s in 0..31 loop
    c := substr(b, s + 1, 1);
    if c = 'w' then
      whites := whites || (s + 1)::text;
    elsif c = 'W' then
      whites := whites || ('K' || (s + 1));
    elsif c = 'b' then
      blacks := blacks || (s + 1)::text;
    elsif c = 'B' then
      blacks := blacks || ('K' || (s + 1));
    end if;
  end loop;
  return (case side when 'black' then 'B' else 'W' end) || ':W' || array_to_string(whites, ',') || ':B' || array_to_string(blacks, ',');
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
  if p_color is null or p_color not in ('black', 'white') then
    raise exception 'bad_color' using errcode = '22023';
  end if;
  if p_invited is not null and (p_invited = auth.uid() or not shoutan_app.player_exists(p_invited)) then
    raise exception 'bad_player' using errcode = '22023';
  end if;
  insert into public.games (rules_version, black, white, created_by, invited)
  values (
    1,
    case when p_color = 'black' then auth.uid() end,
    case when p_color = 'white' then auth.uid() end,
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
  set black = coalesce(black, auth.uid()), white = coalesce(white, auth.uid()), status = 'playing', updated_at = now()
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
  if auth.uid() is distinct from g.black and auth.uid() is distinct from g.white then
    raise exception 'not_your_game' using errcode = '42501';
  end if;
  if p_n is distinct from g.move_count + 1 then
    raise exception 'out_of_sync' using errcode = '40001';
  end if;
  return g;
end;
$$;

-- The caller's turn: the squares its piece passes through, the start first. Ends the game when the
-- other player has no move, or by a third repetition or the forty-move rule, judged in that order as
-- the rules on the phone judge them.
create function public.play(p_game uuid, p_n int, p_path int[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  g public.games := public.game_for_move(p_game, p_n);
  me text := g.to_play;
  them text := case g.to_play when 'black' then 'white' else 'black' end;
  mine text := left(g.to_play, 1);
  theirs text := left(them, 1);
  mover uuid := case g.to_play when 'black' then g.black else g.white end;
  len int := coalesce(array_length(p_path, 1), 0);
  last_row int := case g.to_play when 'black' then 7 else 0 end;
  piece text;
  king boolean;
  work text;
  taken int[] := '{}';
  at int;
  nxt int;
  over int;
  d int;
  i int;
  crowned boolean;
  b text;
  irreversible boolean;
  quiet_now int;
  fresh int;
  key text;
  seen int;
  new_result jsonb;
begin
  if auth.uid() is distinct from mover then
    raise exception 'not_your_turn' using errcode = '42501';
  end if;
  if len < 2 or exists (select 1 from unnest(p_path) s where s is null or s not between 0 and 31) then
    raise exception 'bad_square' using errcode = '22023';
  end if;
  piece := substr(g.board, p_path[1] + 1, 1);
  if lower(piece) <> mine then
    raise exception 'not_yours' using errcode = '22023';
  end if;
  king := piece = upper(piece);
  -- The piece leaves its square for the turn; jumped pieces stay until the turn ends.
  work := overlay(g.board placing '.' from p_path[1] + 1 for 1);
  at := p_path[1];
  if len = 2 and p_path[2] = any(array(select public.toward(at, x, 1) from unnest(public.directions(piece)) x))
     and substr(work, p_path[2] + 1, 1) = '.' then
    -- A step, allowed only when no jump is on.
    if public.has_capture(g.board, mine) then
      raise exception 'illegal' using errcode = '22023';
    end if;
    at := p_path[2];
  else
    for i in 2..len loop
      nxt := p_path[i];
      over := -1;
      foreach d in array public.directions(piece) loop
        if public.toward(at, d, 2) = nxt then
          over := public.toward(at, d, 1);
        end if;
      end loop;
      if over < 0 or substr(work, nxt + 1, 1) <> '.' or over = any(taken)
         or substr(work, over + 1, 1) = '.' or lower(substr(work, over + 1, 1)) <> theirs then
        raise exception 'illegal' using errcode = '22023';
      end if;
      taken := taken || over;
      at := nxt;
      -- A man crowned by a jump stops there.
      if not king and at / 4 = last_row and i < len then
        raise exception 'illegal' using errcode = '22023';
      end if;
    end loop;
    -- The piece keeps jumping while it can, unless it was just crowned.
    if (king or at / 4 <> last_row) and public.can_jump(work, at, piece, taken) then
      raise exception 'illegal' using errcode = '22023';
    end if;
  end if;
  crowned := not king and at / 4 = last_row;
  b := work;
  foreach over in array taken loop
    b := overlay(b placing '.' from over + 1 for 1);
  end loop;
  b := overlay(b placing (case when crowned then upper(piece) else piece end) from at + 1 for 1);
  irreversible := cardinality(taken) > 0 or not king;
  quiet_now := case when irreversible then 0 else g.quiet + 1 end;
  fresh := case when irreversible then p_n else g.fresh_from end;
  key := public.position_key(b, them);
  insert into public.game_events (game_id, n, player, event, position)
  values (p_game, p_n, auth.uid(), jsonb_build_object('color', me, 'path', to_jsonb(p_path)), key);
  -- Positions since the last capture or man's move; the start counts when there was none.
  select count(*) into seen from public.game_events where game_id = p_game and n >= fresh and position = key;
  if fresh = 0 and key = 'B:W21,22,23,24,25,26,27,28,29,30,31,32:B1,2,3,4,5,6,7,8,9,10,11,12' then
    seen := seen + 1;
  end if;
  if not public.has_move(b, theirs) then
    new_result := jsonb_build_object('winner', me, 'reason', (case when strpos(lower(b), theirs) > 0 then 'blocked' else 'captured' end));
  elsif seen >= 3 then
    new_result := jsonb_build_object('winner', null, 'reason', 'repetition');
  elsif quiet_now >= 80 then
    new_result := jsonb_build_object('winner', null, 'reason', 'moveLimit');
  end if;
  update public.games
  set board = b,
      quiet = quiet_now,
      fresh_from = fresh,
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
  color text := case when auth.uid() = g.black then 'black' else 'white' end;
begin
  insert into public.game_events (game_id, n, player, event)
  values (p_game, p_n, auth.uid(), jsonb_build_object('kind', 'resign', 'color', color));
  update public.games
  set move_count = p_n,
      status = 'over',
      result = jsonb_build_object('winner', case color when 'black' then 'white' else 'black' end, 'reason', 'resignation'),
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
    case new.to_play when 'black' then new.black else new.white end,
    case new.to_play when 'black' then new.white else new.black end,
    'checkers', new.id, 'turn', '{}'::jsonb
  );
  return null;
end;
$$;

create function public.notify_invitation() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform shoutan_app.notify_player(new.invited, new.created_by, 'checkers', new.id, 'invitation', '{}'::jsonb);
  return null;
end;
$$;

create trigger games_notify_turn after update of move_count on public.games
  for each row when (new.move_count > old.move_count and new.status = 'playing')
  execute function public.notify_turn();
create trigger games_notify_invitation after insert on public.games
  for each row when (new.invited is not null)
  execute function public.notify_invitation();

revoke execute on function public.toward(int, int, int), public.directions(text), public.can_jump(text, int, text, int[]),
  public.has_capture(text, text), public.has_move(text, text), public.position_key(text, text), public.open_game(text, uuid),
  public.join_game(uuid), public.cancel_game(uuid), public.game_for_move(uuid, int), public.play(uuid, int, int[]),
  public.resign(uuid, int), public.notify_turn(), public.notify_invitation() from public, anon;
revoke execute on function public.toward(int, int, int), public.directions(text), public.can_jump(text, int, text, int[]),
  public.has_capture(text, text), public.has_move(text, text), public.position_key(text, text), public.game_for_move(uuid, int),
  public.notify_turn(), public.notify_invitation() from authenticated;
grant execute on function public.open_game(text, uuid), public.join_game(uuid), public.cancel_game(uuid),
  public.play(uuid, int, int[]), public.resign(uuid, int) to authenticated;

-- Phones follow a game, and the lobby, through changes to its row.
alter publication supabase_realtime add table public.games;
