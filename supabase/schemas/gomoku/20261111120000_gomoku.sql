-- Gomoku's online games: freestyle on 15×15, Black first, five or more in a row wins, a full board
-- draws (`src/games/gomoku/rules/rules.ts`). The server is the authority: it keeps the board, checks
-- every move and decides the result, so the events need no hash chain. An event is numbered by `n`;
-- a stale `n` means the phone missed one and must reload.

create table public.games (
  id uuid primary key default gen_random_uuid(),
  -- `RULES_VERSION` in `src/games/gomoku/rules/rules.ts`; a newer app may create games under a higher one.
  rules_version int not null check (rules_version >= 1),
  black uuid references shoutan_app.players (id) on delete set null,
  white uuid references shoutan_app.players (id) on delete set null,
  created_by uuid not null references shoutan_app.players (id) on delete cascade,
  -- When set, only this member may join.
  invited uuid references shoutan_app.players (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'playing', 'over')),
  to_play text not null default 'black' check (to_play in ('black', 'white')),
  move_count int not null default 0 check (move_count >= 0),
  -- One character per point, row by row from the top left: '.' empty, 'b' black, 'w' white.
  board text not null default repeat('.', 225) check (board ~ '^[.bw]{225}$'),
  -- {"winner": "black" | "white" | null, "reason": "five" | "resignation" | "draw"} once over.
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index games_updated_at_idx on public.games (updated_at desc);

create table public.game_events (
  game_id uuid not null references public.games (id) on delete cascade,
  n int not null check (n >= 1),
  player uuid not null references shoutan_app.players (id) on delete cascade,
  -- {"kind": "play", "color", "point"} or {"kind": "resign", "color"}: a `Move` of the rules.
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
-- A 15×15 board holds 225 stones, and a resignation follows at most.
create trigger game_events_limit before insert on public.game_events
  for each row execute function shoutan_app.limit_game_events('226');

-- Whether the stone on `p_point` is part of an unbroken line of five or more of its colour.
create function public.five_through(p_board text, p_point int) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  cell text := substr(p_board, p_point + 1, 1);
  r int := p_point / 15;
  c int := p_point % 15;
  directions int[] := array[[0, 1], [1, 0], [1, 1], [1, -1]];
  i int;
  s int;
  len int;
  rr int;
  cc int;
begin
  for i in 1..4 loop
    len := 1;
    foreach s in array array[1, -1] loop
      rr := r + s * directions[i][1];
      cc := c + s * directions[i][2];
      while rr between 0 and 14 and cc between 0 and 14 and substr(p_board, rr * 15 + cc + 1, 1) = cell loop
        len := len + 1;
        rr := rr + s * directions[i][1];
        cc := cc + s * directions[i][2];
      end loop;
    end loop;
    if len >= 5 then
      return true;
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

-- Places the caller's stone on `p_point` (row by row from the top left), and ends the game at five
-- in a row or a full board.
create function public.play(p_game uuid, p_n int, p_point int) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  g public.games := public.game_for_move(p_game, p_n);
  new_board text;
  new_result jsonb;
begin
  if auth.uid() is distinct from (case g.to_play when 'black' then g.black else g.white end) then
    raise exception 'not_your_turn' using errcode = '42501';
  end if;
  if p_point is null or p_point < 0 or p_point >= 225 then
    raise exception 'bad_point' using errcode = '22023';
  end if;
  if substr(g.board, p_point + 1, 1) <> '.' then
    raise exception 'occupied' using errcode = '22023';
  end if;
  new_board := overlay(g.board placing left(g.to_play, 1) from p_point + 1 for 1);
  new_result := case
    when public.five_through(new_board, p_point) then jsonb_build_object('winner', g.to_play, 'reason', 'five')
    when position('.' in new_board) = 0 then jsonb_build_object('winner', null, 'reason', 'draw')
  end;
  insert into public.game_events (game_id, n, player, event)
  values (p_game, p_n, auth.uid(), jsonb_build_object('kind', 'play', 'color', g.to_play, 'point', p_point));
  update public.games
  set board = new_board,
      move_count = p_n,
      to_play = case g.to_play when 'black' then 'white' else 'black' end,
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
    'gomoku', new.id, 'turn', '{}'::jsonb
  );
  return null;
end;
$$;

create function public.notify_invitation() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform shoutan_app.notify_player(new.invited, new.created_by, 'gomoku', new.id, 'invitation', '{}'::jsonb);
  return null;
end;
$$;

create trigger games_notify_turn after update of move_count on public.games
  for each row when (new.move_count > old.move_count and new.status = 'playing')
  execute function public.notify_turn();
create trigger games_notify_invitation after insert on public.games
  for each row when (new.invited is not null)
  execute function public.notify_invitation();

revoke execute on function public.five_through(text, int), public.open_game(text, uuid), public.join_game(uuid),
  public.cancel_game(uuid), public.game_for_move(uuid, int), public.play(uuid, int, int), public.resign(uuid, int),
  public.notify_turn(), public.notify_invitation() from public, anon;
revoke execute on function public.five_through(text, int), public.game_for_move(uuid, int), public.notify_turn(),
  public.notify_invitation() from authenticated;
grant execute on function public.open_game(text, uuid), public.join_game(uuid), public.cancel_game(uuid),
  public.play(uuid, int, int), public.resign(uuid, int) to authenticated;

-- Phones follow a game, and the lobby, through changes to its row.
alter publication supabase_realtime add table public.games;
