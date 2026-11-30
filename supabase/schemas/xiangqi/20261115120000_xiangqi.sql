-- Xiangqi online games (`src/games/xiangqi/rules/rules.ts`): Red first; only moves that leave the
-- mover's general safe, and never the two generals facing on an open file. A player with no legal
-- move loses. A position met a third time since the last capture or soldier moving forward ends the
-- game: the player who gave check with every move since it first came loses, and otherwise it is a
-- draw. Sixty moves each with no capture, and a board with no chariot, horse, cannon or soldier, draw.
-- The server is the authority: it keeps the position, checks every move and decides the result, so
-- the events need no hash chain. An event is numbered by `n`; a stale `n` means the phone missed one.
--
-- Point p is file p % 9 (a–i, from Red's left) and rank p / 9 (0–9, from Red's side): a0 is 0, i9 89.
-- The board is 90 characters, point 0 first: '.' empty, 'KABNRCP' Red's general, advisor, elephant,
-- horse, chariot, cannon and soldier, 'kabnrcp' Black's.

create table public.games (
  id uuid primary key default gen_random_uuid(),
  -- `RULES_VERSION` in `src/games/xiangqi/rules/rules.ts`; a newer app may create games under a higher one.
  rules_version int not null check (rules_version >= 1),
  red uuid references shoutan_app.players (id) on delete set null,
  black uuid references shoutan_app.players (id) on delete set null,
  created_by uuid not null references shoutan_app.players (id) on delete cascade,
  -- When set, only this member may join.
  invited uuid references shoutan_app.players (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'playing', 'over')),
  to_play text not null default 'red' check (to_play in ('red', 'black')),
  move_count int not null default 0 check (move_count >= 0),
  board text not null default
    'RNBAKABNR' || repeat('.', 9) || '.C.....C.' || 'P.P.P.P.P' || repeat('.', 18) || 'p.p.p.p.p' || '.c.....c.' || repeat('.', 9) || 'rnbakabnr'
    check (board ~ '^[.KABNRCPkabnrcp]{90}$'),
  -- Half-moves since the last capture.
  halfmoves int not null default 0 check (halfmoves >= 0),
  -- The event that made the last capture or soldier's forward step, 0 for none: positions before it
  -- can't come again, so repetitions are counted from it.
  fresh_from int not null default 0 check (fresh_from >= 0),
  -- {"winner": "red" | "black" | null, "reason": "checkmate" | "stalemate" | "perpetualCheck" |
  -- "resignation" | "material" | "repetition" | "moveLimit"} once over.
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index games_updated_at_idx on public.games (updated_at desc);

create table public.game_events (
  game_id uuid not null references public.games (id) on delete cascade,
  n int not null check (n >= 1),
  player uuid not null references shoutan_app.players (id) on delete cascade,
  -- {"color", "from", "to"} or {"kind": "resign", "color"}: a `Move` of the rules.
  event jsonb not null,
  -- `positionKey` of the position the move left, for counting repetitions; null after a resignation.
  position text,
  -- Whether the move left the other general in check, for judging a repetition.
  checked boolean,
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
-- Longer than the longest game the sixty-move rule allows: at most 30 captures, each after fewer than
-- 120 half-moves, so no legal game is cut off.
create trigger game_events_limit before insert on public.game_events
  for each row execute function shoutan_app.limit_game_events('4000');

-- Whether the general on `s` is attacked by `by` ('red' or 'black'). The other general on the same
-- file with nothing between counts, which is what keeps the generals from facing. Advisors and
-- elephants never leave their own side, so they never reach the other general.
create function public.attacked(b text, s int, by text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  red boolean := by = 'red';
  f int := s % 9;
  r int := s / 9;
  chariot text := case when red then 'R' else 'r' end;
  cannon text := case when red then 'C' else 'c' end;
  horse text := case when red then 'N' else 'n' end;
  soldier text := case when red then 'P' else 'p' end;
  general text := case when red then 'K' else 'k' end;
  -- Along the rank, then along the file.
  df int[] := array[1, -1, 0, 0];
  dr int[] := array[0, 0, 1, -1];
  hf int[] := array[1, 2, 2, 1, -1, -2, -2, -1];
  hr int[] := array[2, 1, -1, -2, -2, -1, 1, 2];
  behind int := case when red then r - 1 else r + 1 end;
  crossed boolean := case when red then r >= 5 else r <= 4 end;
  i int;
  tf int;
  tr int;
  lf int;
  lr int;
  screens int;
  c text;
begin
  for i in 1..4 loop
    tf := f + df[i];
    tr := r + dr[i];
    screens := 0;
    while tf between 0 and 8 and tr between 0 and 9 loop
      c := substr(b, tr * 9 + tf + 1, 1);
      if c <> '.' then
        if screens = 0 then
          if c = chariot or (i > 2 and c = general) then
            return true;
          end if;
          screens := 1;
        else
          if c = cannon then
            return true;
          end if;
          exit;
        end if;
      end if;
      tf := tf + df[i];
      tr := tr + dr[i];
    end loop;
  end loop;
  -- A horse that steps (hf, hr) onto `s`, unless the point next to it on the way is taken.
  for i in 1..8 loop
    tf := f - hf[i];
    tr := r - hr[i];
    if tf between 0 and 8 and tr between 0 and 9 and substr(b, tr * 9 + tf + 1, 1) = horse then
      lf := tf + (hf[i] / 2);
      lr := tr + (hr[i] / 2);
      if substr(b, lr * 9 + lf + 1, 1) = '.' then
        return true;
      end if;
    end if;
  end loop;
  if behind between 0 and 9 and substr(b, behind * 9 + f + 1, 1) = soldier then
    return true;
  end if;
  -- A soldier beside `s` attacks it once across the river, which for `s` on that row it is.
  if crossed then
    if f > 0 and substr(b, r * 9 + f, 1) = soldier then
      return true;
    end if;
    if f < 8 and substr(b, r * 9 + f + 2, 1) = soldier then
      return true;
    end if;
  end if;
  return false;
end;
$$;

-- Whether the move from `p_from` to `p_to` follows how the piece there moves, before the general's
-- safety: the palace for the general and advisors, the elephant's eye and river, the horse's leg, the
-- cannon's one screen to take, and the soldier's sideways step only across the river.
create function public.reaches(b text, p_from int, p_to int, side text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  red boolean := side = 'red';
  kind text := lower(substr(b, p_from + 1, 1));
  dest text := substr(b, p_to + 1, 1);
  df int := p_to % 9 - p_from % 9;
  dr int := p_to / 9 - p_from / 9;
  forward int := case when red then 1 else -1 end;
  crossed boolean := case when red then p_from / 9 >= 5 else p_from / 9 <= 4 end;
  in_palace boolean := p_to % 9 between 3 and 5 and (p_to / 9 <= 2 or p_to / 9 >= 7);
  step int;
  between_count int := 0;
  s int;
begin
  if p_from = p_to or (dest <> '.' and (dest ~ '[KABNRCP]') = red) then
    return false;
  end if;
  if kind = 'k' then
    return abs(df) + abs(dr) = 1 and in_palace;
  end if;
  if kind = 'a' then
    return abs(df) = 1 and abs(dr) = 1 and in_palace;
  end if;
  if kind = 'b' then
    return abs(df) = 2 and abs(dr) = 2 and (p_from / 9 <= 4) = (p_to / 9 <= 4)
      and substr(b, p_from + (dr / 2) * 9 + df / 2 + 1, 1) = '.';
  end if;
  if kind = 'n' then
    if abs(df) = 1 and abs(dr) = 2 then
      return substr(b, p_from + (dr / 2) * 9 + 1, 1) = '.';
    end if;
    if abs(df) = 2 and abs(dr) = 1 then
      return substr(b, p_from + df / 2 + 1, 1) = '.';
    end if;
    return false;
  end if;
  if kind = 'p' then
    return (df = 0 and dr = forward) or (dr = 0 and abs(df) = 1 and crossed);
  end if;
  if (df = 0) = (dr = 0) then
    return false;
  end if;
  step := sign(dr)::int * 9 + sign(df)::int;
  s := p_from + step;
  while s <> p_to loop
    if substr(b, s + 1, 1) <> '.' then
      between_count := between_count + 1;
    end if;
    s := s + step;
  end loop;
  if kind = 'r' then
    return between_count = 0;
  end if;
  -- A cannon: slides to an empty point, takes over exactly one screen.
  return (dest = '.' and between_count = 0) or (dest <> '.' and between_count = 1);
end;
$$;

create function public.moved(b text, p_from int, p_to int) returns text
language sql immutable set search_path = ''
as $$
  select overlay(overlay(b placing '.' from p_from + 1 for 1) placing substr(b, p_from + 1, 1) from p_to + 1 for 1);
$$;

-- Whether `side` may move from `p_from` to `p_to`: the piece moves so, and its own general is safe after.
create function public.legal(b text, p_from int, p_to int, side text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  after text;
  general text := case side when 'red' then 'K' else 'k' end;
  them text := case side when 'red' then 'black' else 'red' end;
begin
  if not public.reaches(b, p_from, p_to, side) then
    return false;
  end if;
  after := public.moved(b, p_from, p_to);
  return not public.attacked(after, strpos(after, general) - 1, them);
end;
$$;

-- Whether `side` has any legal move.
create function public.has_move(b text, side text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  red boolean := side = 'red';
  s int;
  t int;
  c text;
begin
  for s in 0..89 loop
    c := substr(b, s + 1, 1);
    if c <> '.' and (c ~ '[KABNRCP]') = red then
      for t in 0..89 loop
        if public.legal(b, s, t, side) then
          return true;
        end if;
      end loop;
    end if;
  end loop;
  return false;
end;
$$;

-- The rules' `positionKey`: FEN's placement and the side to move.
create function public.position_key(b text, side text) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  ranks text[] := '{}';
  line text;
  gap int;
  r int;
  f int;
  c text;
begin
  for r in reverse 9..0 loop
    line := '';
    gap := 0;
    for f in 0..8 loop
      c := substr(b, r * 9 + f + 1, 1);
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
  return array_to_string(ranks, '/') || ' ' || case side when 'red' then 'w' else 'b' end;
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
  if p_color is null or p_color not in ('red', 'black') then
    raise exception 'bad_color' using errcode = '22023';
  end if;
  if p_invited is not null and (p_invited = auth.uid() or not shoutan_app.player_exists(p_invited)) then
    raise exception 'bad_player' using errcode = '22023';
  end if;
  insert into public.games (rules_version, red, black, created_by, invited)
  values (
    1,
    case when p_color = 'red' then auth.uid() end,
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
  set red = coalesce(red, auth.uid()), black = coalesce(black, auth.uid()), status = 'playing', updated_at = now()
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
  if auth.uid() is distinct from g.red and auth.uid() is distinct from g.black then
    raise exception 'not_your_game' using errcode = '42501';
  end if;
  if p_n is distinct from g.move_count + 1 then
    raise exception 'out_of_sync' using errcode = '40001';
  end if;
  return g;
end;
$$;

-- The caller's move from `p_from` to `p_to`. Ends the game when the other player has no legal move,
-- or by too little material, a third repetition or the sixty-move rule, judged in that order as the
-- rules on the phone judge them.
create function public.play(p_game uuid, p_n int, p_from int, p_to int) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  g public.games := public.game_for_move(p_game, p_n);
  me text := g.to_play;
  them text := case g.to_play when 'red' then 'black' else 'red' end;
  mover uuid := case g.to_play when 'red' then g.red else g.black end;
  piece text;
  capture boolean;
  forward boolean;
  b text;
  half int;
  fresh int;
  key text;
  check_given boolean;
  seen int;
  first_seen int;
  red_checked boolean;
  black_checked boolean;
  new_result jsonb;
begin
  if auth.uid() is distinct from mover then
    raise exception 'not_your_turn' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from not between 0 and 89 or p_to not between 0 and 89 then
    raise exception 'bad_point' using errcode = '22023';
  end if;
  piece := substr(g.board, p_from + 1, 1);
  if piece = '.' or (piece ~ '[KABNRCP]') <> (me = 'red') then
    raise exception 'not_yours' using errcode = '22023';
  end if;
  if not public.legal(g.board, p_from, p_to, me) then
    raise exception 'illegal' using errcode = '22023';
  end if;
  capture := substr(g.board, p_to + 1, 1) <> '.';
  forward := lower(piece) = 'p' and p_from % 9 = p_to % 9;
  b := public.moved(g.board, p_from, p_to);
  half := case when capture then 0 else g.halfmoves + 1 end;
  fresh := case when capture or forward then p_n else g.fresh_from end;
  key := public.position_key(b, them);
  check_given := public.attacked(b, strpos(b, case them when 'red' then 'K' else 'k' end) - 1, me);
  insert into public.game_events (game_id, n, player, event, position, checked)
  values (p_game, p_n, auth.uid(), jsonb_build_object('color', me, 'from', p_from, 'to', p_to), key, check_given);
  -- Positions since the last capture or soldier's step forward; the start counts when there was none.
  select count(*), min(n) into seen, first_seen from public.game_events where game_id = p_game and n >= fresh and position = key;
  if fresh = 0 and key = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w' then
    seen := seen + 1;
    first_seen := 0;
  end if;
  if not public.has_move(b, them) then
    new_result := jsonb_build_object('winner', me, 'reason', (case when check_given then 'checkmate' else 'stalemate' end));
  elsif b !~ '[RNCPrncp]' then
    new_result := jsonb_build_object('winner', null, 'reason', 'material');
  elsif seen >= 3 then
    -- Since the position first came: did each side give check with every move?
    select coalesce(bool_and(checked) filter (where event ->> 'color' = 'red'), true),
           coalesce(bool_and(checked) filter (where event ->> 'color' = 'black'), true)
      into red_checked, black_checked
      from public.game_events where game_id = p_game and n > first_seen and n <= p_n;
    if red_checked <> black_checked then
      new_result := jsonb_build_object('winner', (case when red_checked then 'black' else 'red' end), 'reason', 'perpetualCheck');
    else
      new_result := jsonb_build_object('winner', null, 'reason', 'repetition');
    end if;
  elsif half >= 120 then
    new_result := jsonb_build_object('winner', null, 'reason', 'moveLimit');
  end if;
  update public.games
  set board = b,
      halfmoves = half,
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
  color text := case when auth.uid() = g.red then 'red' else 'black' end;
begin
  insert into public.game_events (game_id, n, player, event)
  values (p_game, p_n, auth.uid(), jsonb_build_object('kind', 'resign', 'color', color));
  update public.games
  set move_count = p_n,
      status = 'over',
      result = jsonb_build_object('winner', case color when 'red' then 'black' else 'red' end, 'reason', 'resignation'),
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
    case new.to_play when 'red' then new.red else new.black end,
    case new.to_play when 'red' then new.black else new.red end,
    'xiangqi', new.id, 'turn', '{}'::jsonb
  );
  return null;
end;
$$;

create function public.notify_invitation() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform shoutan_app.notify_player(new.invited, new.created_by, 'xiangqi', new.id, 'invitation', '{}'::jsonb);
  return null;
end;
$$;

create trigger games_notify_turn after update of move_count on public.games
  for each row when (new.move_count > old.move_count and new.status = 'playing')
  execute function public.notify_turn();
create trigger games_notify_invitation after insert on public.games
  for each row when (new.invited is not null)
  execute function public.notify_invitation();

revoke execute on function public.attacked(text, int, text), public.reaches(text, int, int, text), public.moved(text, int, int),
  public.legal(text, int, int, text), public.has_move(text, text), public.position_key(text, text), public.open_game(text, uuid),
  public.join_game(uuid), public.cancel_game(uuid), public.game_for_move(uuid, int), public.play(uuid, int, int, int),
  public.resign(uuid, int), public.notify_turn(), public.notify_invitation() from public, anon;
revoke execute on function public.attacked(text, int, text), public.reaches(text, int, int, text), public.moved(text, int, int),
  public.legal(text, int, int, text), public.has_move(text, text), public.position_key(text, text), public.game_for_move(uuid, int),
  public.notify_turn(), public.notify_invitation() from authenticated;
grant execute on function public.open_game(text, uuid), public.join_game(uuid), public.cancel_game(uuid),
  public.play(uuid, int, int, int), public.resign(uuid, int) to authenticated;

-- Phones follow a game, and the lobby, through changes to its row.
alter publication supabase_realtime add table public.games;
