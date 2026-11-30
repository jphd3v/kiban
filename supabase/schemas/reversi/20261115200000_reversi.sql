-- Reversi online games, by the World Othello Federation's rules (`src/games/reversi/rules/rules.ts`):
-- the fixed cross in the centre, Black first. A move puts a disc on an empty square so that it closes
-- in one or more straight lines of the other side's discs, in any of the eight directions, and every
-- disc so closed in turns over. A player with no such move passes, and only then; the game ends when
-- neither can move. The player with more discs wins, and the empty squares count for the winner;
-- equal counts draw. The server is the authority: it keeps the position, checks every move, passes
-- the turn and decides the result, so the events need no hash chain. A pass follows from the rules
-- and is never an event, so every phone replays the same moves to the same passes. An event is
-- numbered by `n`; a stale `n` means the phone missed one.
--
-- Square s (0–63) is row s / 8 from the top and column s % 8 from the left, as game records name
-- them: a1 is 0, h1 is 7, h8 is 63. The board is 64 characters, square 0 first: '.' empty, 'b' a
-- black disc, 'w' a white one.

create table public.games (
  id uuid primary key default gen_random_uuid(),
  -- `RULES_VERSION` in `src/games/reversi/rules/rules.ts`; a newer app may create games under a higher one.
  rules_version int not null check (rules_version >= 1),
  black uuid references shoutan_app.players (id) on delete set null,
  white uuid references shoutan_app.players (id) on delete set null,
  created_by uuid not null references shoutan_app.players (id) on delete cascade,
  -- When set, only this member may join.
  invited uuid references shoutan_app.players (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'playing', 'over')),
  -- Stays with the player who just moved when the other has to pass.
  to_play text not null default 'black' check (to_play in ('black', 'white')),
  move_count int not null default 0 check (move_count >= 0),
  -- White on d4 and e5, Black on d5 and e4.
  board text not null default repeat('.', 27) || 'wb' || repeat('.', 6) || 'bw' || repeat('.', 27) check (board ~ '^[.bw]{64}$'),
  -- {"winner": "black" | "white" | null, "reason": "count", "black": n, "white": n}, the scores with
  -- the empty squares counted for the winner, or {"winner", "reason": "resignation"}, once over.
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index games_updated_at_idx on public.games (updated_at desc);

create table public.game_events (
  game_id uuid not null references public.games (id) on delete cascade,
  n int not null check (n >= 1),
  player uuid not null references shoutan_app.players (id) on delete cascade,
  -- {"color", "square"} or {"kind": "resign", "color"}: a `Move` of the rules.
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
-- Every event fills one of the 60 empty squares or resigns, which ends the game, so no game has more.
create trigger game_events_limit before insert on public.game_events
  for each row execute function shoutan_app.limit_game_events('60');

-- The discs a disc of `side` ('b' or 'w') on `s` would turn over: none when the square is taken or
-- the move closes nothing in.
create function public.flips(b text, side text, s int) returns int[]
language plpgsql immutable set search_path = ''
as $$
declare
  theirs text := case side when 'b' then 'w' else 'b' end;
  closed int[] := '{}';
  run int[];
  dr int;
  dc int;
  r int;
  c int;
  cell text;
begin
  if substr(b, s + 1, 1) <> '.' then
    return closed;
  end if;
  for dr in -1..1 loop
    for dc in -1..1 loop
      continue when dr = 0 and dc = 0;
      run := '{}';
      r := s / 8 + dr;
      c := s % 8 + dc;
      while r between 0 and 7 and c between 0 and 7 loop
        cell := substr(b, r * 8 + c + 1, 1);
        if cell <> theirs then
          if cell = side then
            closed := closed || run;
          end if;
          exit;
        end if;
        run := run || (r * 8 + c);
        r := r + dr;
        c := c + dc;
      end loop;
    end loop;
  end loop;
  return closed;
end;
$$;

-- Whether `side` ('b' or 'w') has a square to play on.
create function public.has_move(b text, side text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  s int;
begin
  for s in 0..63 loop
    if substr(b, s + 1, 1) = '.' and cardinality(public.flips(b, side, s)) > 0 then
      return true;
    end if;
  end loop;
  return false;
end;
$$;

-- The result of a board where neither side can move: each side's discs, the empty squares to the winner.
create function public.count_result(b text) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  black int := length(b) - length(replace(b, 'b', ''));
  white int := length(b) - length(replace(b, 'w', ''));
  empty int := 64 - black - white;
begin
  if black = white then
    return jsonb_build_object('winner', null, 'reason', 'count', 'black', black + empty / 2, 'white', white + empty / 2);
  elsif black > white then
    return jsonb_build_object('winner', 'black', 'reason', 'count', 'black', black + empty, 'white', white);
  end if;
  return jsonb_build_object('winner', 'white', 'reason', 'count', 'black', black, 'white', white + empty);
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

-- The caller's disc on `p_square`. The turn goes to the other player if they can move, stays with
-- the caller if only they can (the other passes), and the game ends, counted, when neither can.
create function public.play(p_game uuid, p_n int, p_square int) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  g public.games := public.game_for_move(p_game, p_n);
  me text := g.to_play;
  them text := case g.to_play when 'black' then 'white' else 'black' end;
  mine text := left(g.to_play, 1);
  mover uuid := case g.to_play when 'black' then g.black else g.white end;
  turned int[];
  t int;
  b text;
  next_to_play text;
  new_result jsonb;
begin
  if auth.uid() is distinct from mover then
    raise exception 'not_your_turn' using errcode = '42501';
  end if;
  if p_square is null or p_square not between 0 and 63 then
    raise exception 'bad_square' using errcode = '22023';
  end if;
  turned := public.flips(g.board, mine, p_square);
  if cardinality(turned) = 0 then
    raise exception 'illegal' using errcode = '22023';
  end if;
  b := overlay(g.board placing mine from p_square + 1 for 1);
  foreach t in array turned loop
    b := overlay(b placing mine from t + 1 for 1);
  end loop;
  insert into public.game_events (game_id, n, player, event)
  values (p_game, p_n, auth.uid(), jsonb_build_object('color', me, 'square', p_square));
  if public.has_move(b, left(them, 1)) then
    next_to_play := them;
  elsif public.has_move(b, mine) then
    next_to_play := me;
  else
    next_to_play := them;
    new_result := public.count_result(b);
  end if;
  update public.games
  set board = b,
      move_count = p_n,
      to_play = next_to_play,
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
    'reversi', new.id, 'turn', '{}'::jsonb
  );
  return null;
end;
$$;

create function public.notify_invitation() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform shoutan_app.notify_player(new.invited, new.created_by, 'reversi', new.id, 'invitation', '{}'::jsonb);
  return null;
end;
$$;

-- A turn is news only when it changes hands: after a pass the player who just moved moves again, and
-- has the game in front of them.
create trigger games_notify_turn after update of move_count on public.games
  for each row when (new.move_count > old.move_count and new.status = 'playing' and new.to_play <> old.to_play)
  execute function public.notify_turn();
create trigger games_notify_invitation after insert on public.games
  for each row when (new.invited is not null)
  execute function public.notify_invitation();

revoke execute on function public.flips(text, text, int), public.has_move(text, text), public.count_result(text),
  public.open_game(text, uuid), public.join_game(uuid), public.cancel_game(uuid), public.game_for_move(uuid, int),
  public.play(uuid, int, int), public.resign(uuid, int), public.notify_turn(), public.notify_invitation() from public, anon;
revoke execute on function public.flips(text, text, int), public.has_move(text, text), public.count_result(text),
  public.game_for_move(uuid, int), public.notify_turn(), public.notify_invitation() from authenticated;
grant execute on function public.open_game(text, uuid), public.join_game(uuid), public.cancel_game(uuid),
  public.play(uuid, int, int), public.resign(uuid, int) to authenticated;

-- Phones follow a game, and the lobby, through changes to its row.
alter publication supabase_realtime add table public.games;
