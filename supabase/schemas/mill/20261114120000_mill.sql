-- Nine Men's Morris online games (`src/games/mill/rules/rules.ts`): nine pieces each, White first;
-- placing, then moving along the lines, flying with three pieces; a mill takes one piece, not one in a
-- mill unless all are; two pieces left or no move loses; fifty moves without a mill after placing
-- draw. The server is the authority: it keeps the board, checks every turn and decides the result, so
-- the events need no hash chain. An event is numbered by `n`; a stale `n` means the phone missed one
-- and must reload.
--
-- Point p is on ring p / 8 (0 outer, 1 middle, 2 inner) at position p % 8, clockwise from the ring's
-- top-left corner: even positions are corners, odd ones midpoints, and midpoints join the next ring.

create table public.games (
  id uuid primary key default gen_random_uuid(),
  -- `RULES_VERSION` in `src/games/mill/rules/rules.ts`; a newer app may create games under a higher one.
  rules_version int not null check (rules_version >= 1),
  white uuid references shoutan_app.players (id) on delete set null,
  black uuid references shoutan_app.players (id) on delete set null,
  created_by uuid not null references shoutan_app.players (id) on delete cascade,
  -- When set, only this member may join.
  invited uuid references shoutan_app.players (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'playing', 'over')),
  to_play text not null default 'white' check (to_play in ('white', 'black')),
  move_count int not null default 0 check (move_count >= 0),
  -- One character per point: '.' empty, 'w' white, 'b' black.
  board text not null default repeat('.', 24) check (board ~ '^[.wb]{24}$'),
  in_hand_white int not null default 9 check (in_hand_white between 0 and 9),
  in_hand_black int not null default 9 check (in_hand_black between 0 and 9),
  -- Moves in a row, after placing, without a mill.
  quiet int not null default 0 check (quiet >= 0),
  -- {"winner": "white" | "black" | null, "reason": "pieces" | "blocked" | "resignation" | "draw"} once over.
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index games_updated_at_idx on public.games (updated_at desc);

create table public.game_events (
  game_id uuid not null references public.games (id) on delete cascade,
  n int not null check (n >= 1),
  player uuid not null references shoutan_app.players (id) on delete cascade,
  -- {"kind": "place", "color", "to", "remove"?}, {"kind": "move", "color", "from", "to", "remove"?}
  -- or {"kind": "resign", "color"}: a `Move` of the rules.
  event jsonb not null,
  created_at timestamptz not null default now(),
  primary key (game_id, n)
);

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
-- Eighteen placements, at most thirteen mills each followed by under fifty quiet moves, and a resignation.
create trigger game_events_limit before insert on public.game_events
  for each row execute function shoutan_app.limit_game_events('1000');

-- The points next to `p` along a line.
create function public.neighbours(p int) returns int[]
language plpgsql immutable set search_path = ''
as $$
declare
  ring int := p / 8;
  pos int := p % 8;
  near int[] := array[ring * 8 + (pos + 1) % 8, ring * 8 + (pos + 7) % 8];
begin
  if pos % 2 = 1 then
    if ring > 0 then
      near := near || (p - 8);
    end if;
    if ring < 2 then
      near := near || (p + 8);
    end if;
  end if;
  return near;
end;
$$;

-- Whether the piece on `p` is in a mill: three of its colour along one of the two lines through it.
create function public.in_mill(p_board text, p int) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  cell text := substr(p_board, p + 1, 1);
  ring int := p / 8;
  pos int := p % 8;
  lines int[];
  i int;
begin
  if cell = '.' then
    return false;
  end if;
  if pos % 2 = 0 then
    lines := array[
      ring * 8 + pos, ring * 8 + (pos + 1) % 8, ring * 8 + (pos + 2) % 8,
      ring * 8 + (pos + 6) % 8, ring * 8 + (pos + 7) % 8, ring * 8 + pos
    ];
  else
    lines := array[ring * 8 + pos - 1, ring * 8 + pos, ring * 8 + (pos + 1) % 8, pos, pos + 8, pos + 16];
  end if;
  for i in 0..1 loop
    if substr(p_board, lines[i * 3 + 1] + 1, 1) = cell
      and substr(p_board, lines[i * 3 + 2] + 1, 1) = cell
      and substr(p_board, lines[i * 3 + 3] + 1, 1) = cell then
      return true;
    end if;
  end loop;
  return false;
end;
$$;

-- The pieces of `p_cell` ('w' or 'b') that may be taken: those outside mills, or all when every one is in a mill.
create function public.removable(p_board text, p_cell text) returns int[]
language plpgsql immutable set search_path = ''
as $$
declare
  mine int[] := '{}';
  free int[] := '{}';
  p int;
begin
  for p in 0..23 loop
    if substr(p_board, p + 1, 1) = p_cell then
      mine := mine || p;
      if not public.in_mill(p_board, p) then
        free := free || p;
      end if;
    end if;
  end loop;
  return case when cardinality(free) > 0 then free else mine end;
end;
$$;

create function public.pieces(p_board text, p_cell text) returns int
language sql immutable set search_path = ''
as $$ select length(p_board) - length(replace(p_board, p_cell, '')) $$;

-- Whether `p_cell` has a move: pieces to place, three or fewer (they fly), or a piece with an empty neighbour.
create function public.can_move(p_board text, p_cell text, p_in_hand int) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  p int;
  q int;
begin
  if p_in_hand > 0 or public.pieces(p_board, p_cell) <= 3 then
    return true;
  end if;
  for p in 0..23 loop
    if substr(p_board, p + 1, 1) = p_cell then
      foreach q in array public.neighbours(p) loop
        if substr(p_board, q + 1, 1) = '.' then
          return true;
        end if;
      end loop;
    end if;
  end loop;
  return false;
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

-- The caller's turn: a piece placed on `p_to` (with `p_from` null) or moved from `p_from` to `p_to`,
-- and `p_remove`, the other player's piece it takes when it closes a mill. Ends the game when the
-- other player is left with two pieces or no move, or at the fiftieth quiet move.
create function public.play(p_game uuid, p_n int, p_from int, p_to int, p_remove int) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  g public.games := public.game_for_move(p_game, p_n);
  me text := left(g.to_play, 1);
  them text := case g.to_play when 'white' then 'b' else 'w' end;
  hand int := case g.to_play when 'white' then g.in_hand_white else g.in_hand_black end;
  their_hand int := case g.to_play when 'white' then g.in_hand_black else g.in_hand_white end;
  b text := g.board;
  milled boolean;
  new_quiet int;
  new_result jsonb;
  event jsonb;
begin
  if auth.uid() is distinct from (case g.to_play when 'white' then g.white else g.black end) then
    raise exception 'not_your_turn' using errcode = '42501';
  end if;
  if hand > 0 and p_from is not null then
    raise exception 'must_place' using errcode = '22023';
  end if;
  if hand = 0 and p_from is null then
    raise exception 'must_move' using errcode = '22023';
  end if;
  if p_to is null or p_to not between 0 and 23 or (p_from is not null and p_from not between 0 and 23)
    or (p_remove is not null and p_remove not between 0 and 23) then
    raise exception 'bad_point' using errcode = '22023';
  end if;
  if p_from is not null and substr(b, p_from + 1, 1) <> me then
    raise exception 'not_yours' using errcode = '22023';
  end if;
  if substr(b, p_to + 1, 1) <> '.' then
    raise exception 'occupied' using errcode = '22023';
  end if;
  if p_from is not null and public.pieces(b, me) > 3 and not (p_to = any (public.neighbours(p_from))) then
    raise exception 'not_adjacent' using errcode = '22023';
  end if;
  if p_from is not null then
    b := overlay(b placing '.' from p_from + 1 for 1);
  end if;
  b := overlay(b placing me from p_to + 1 for 1);
  milled := public.in_mill(b, p_to);
  if p_remove is not null then
    if not milled then
      raise exception 'no_mill' using errcode = '22023';
    end if;
    if not (p_remove = any (public.removable(b, them))) then
      raise exception 'cannot_remove' using errcode = '22023';
    end if;
    b := overlay(b placing '.' from p_remove + 1 for 1);
  elsif milled and cardinality(public.removable(b, them)) > 0 then
    raise exception 'remove_required' using errcode = '22023';
  end if;
  if p_from is null then
    hand := hand - 1;
  end if;
  new_quiet := case when p_from is not null and not milled then g.quiet + 1 else 0 end;
  new_result := case
    when public.pieces(b, them) + their_hand < 3 then jsonb_build_object('winner', g.to_play, 'reason', 'pieces')
    when not public.can_move(b, them, their_hand) then jsonb_build_object('winner', g.to_play, 'reason', 'blocked')
    when new_quiet >= 50 then jsonb_build_object('winner', null, 'reason', 'draw')
  end;
  event := case
    when p_from is null then jsonb_build_object('kind', 'place', 'color', g.to_play, 'to', p_to)
    else jsonb_build_object('kind', 'move', 'color', g.to_play, 'from', p_from, 'to', p_to)
  end;
  if p_remove is not null then
    event := event || jsonb_build_object('remove', p_remove);
  end if;
  insert into public.game_events (game_id, n, player, event) values (p_game, p_n, auth.uid(), event);
  update public.games
  set board = b,
      in_hand_white = case g.to_play when 'white' then hand else g.in_hand_white end,
      in_hand_black = case g.to_play when 'black' then hand else g.in_hand_black end,
      quiet = new_quiet,
      move_count = p_n,
      to_play = case g.to_play when 'white' then 'black' else 'white' end,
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
    'mill', new.id, 'turn', '{}'::jsonb
  );
  return null;
end;
$$;

create function public.notify_invitation() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform shoutan_app.notify_player(new.invited, new.created_by, 'mill', new.id, 'invitation', '{}'::jsonb);
  return null;
end;
$$;

create trigger games_notify_turn after update of move_count on public.games
  for each row when (new.move_count > old.move_count and new.status = 'playing')
  execute function public.notify_turn();
create trigger games_notify_invitation after insert on public.games
  for each row when (new.invited is not null)
  execute function public.notify_invitation();

revoke execute on function public.neighbours(int), public.in_mill(text, int), public.removable(text, text),
  public.pieces(text, text), public.can_move(text, text, int), public.open_game(text, uuid), public.join_game(uuid),
  public.cancel_game(uuid), public.game_for_move(uuid, int), public.play(uuid, int, int, int, int),
  public.resign(uuid, int), public.notify_turn(), public.notify_invitation() from public, anon;
revoke execute on function public.neighbours(int), public.in_mill(text, int), public.removable(text, text),
  public.pieces(text, text), public.can_move(text, text, int), public.game_for_move(uuid, int), public.notify_turn(),
  public.notify_invitation() from authenticated;
grant execute on function public.open_game(text, uuid), public.join_game(uuid), public.cancel_game(uuid),
  public.play(uuid, int, int, int, int), public.resign(uuid, int) to authenticated;

-- Phones follow a game, and the lobby, through changes to its row.
alter publication supabase_realtime add table public.games;
