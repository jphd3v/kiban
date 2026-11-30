-- Finished-game records learn `meta.app.commit`: the commit the app was built from, twelve hex digits and `-dirty` when it had
-- changes of its own (`src/go/finished.ts`). Every record the server accepted before is still accepted.
create or replace function public.valid_game_record(r jsonb) returns boolean -- compatible: accepts every record it did before, and records with `meta.app.commit`
language plpgsql stable set search_path = ''
as $$
declare
  c jsonb;
  m jsonb;
  res jsonb;
  board int;
  handicap int;
  first jsonb;
  colours jsonb := '["black", "white"]';
  -- Lower case, as the phone and the server write ids.
  uuid_pattern text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  komi numeric;
  t jsonb;
begin
  if jsonb_typeof(r) is distinct from 'object' or public.record_int(r -> 'format') is distinct from 1
    or not public.record_keys(r, '{format,id,startedAt,endedAt,core,meta}') then
    return false;
  end if;
  if jsonb_typeof(r -> 'id') is distinct from 'string' or (r ->> 'id') !~ uuid_pattern then
    return false;
  end if;
  if not public.record_utc(r -> 'startedAt') or not public.record_utc(r -> 'endedAt')
    or public.record_time(r -> 'startedAt') > public.record_time(r -> 'endedAt') then
    return false;
  end if;

  c := r -> 'core';
  -- Rules from this app's version (`RULES_VERSION`) to far beyond any there will be.
  if jsonb_typeof(c) is distinct from 'object'
    or not public.record_keys(c, '{rules,size,komi,setup,first,moves,dead,result}')
    or coalesce(public.record_int(c -> 'rules') not between 4 and 1000, true)
    or coalesce(public.record_int(c -> 'size') not in (9, 13, 19), true) then
    return false;
  end if;
  board := public.record_int(c -> 'size');
  if not public.record_half(c -> 'komi') then
    return false;
  end if;
  komi := (c ->> 'komi')::numeric;
  if abs(komi) >= board * board then
    return false;
  end if;
  if jsonb_typeof(c -> 'setup') is distinct from 'object' or not public.record_keys(c -> 'setup', '{black,white}')
    or not public.record_points(c #> '{setup,black}', 0, board, board * board)
    or jsonb_typeof(c #> '{setup,white}') is distinct from 'array' or jsonb_array_length(c #> '{setup,white}') <> 0
    or not public.record_points(c -> 'moves', -1, board, 2147483647)
    or not public.record_points(c -> 'dead', 0, board, board * board) then
    return false;
  end if;
  -- Every game starts as the app sets it up: Black's handicap stones, if any, and then White moves first.
  first := case when jsonb_array_length(c #> '{setup,black}') > 0 then '"white"' else '"black"' end;
  if not public.record_ascending(c -> 'dead') or c -> 'first' is distinct from first then
    return false;
  end if;

  res := c -> 'result';
  if jsonb_typeof(res) is distinct from 'object' or not public.record_keys(res, '{winner,reason,margin}')
    or jsonb_typeof(res -> 'winner') is distinct from 'string' or not colours @> jsonb_build_array(res -> 'winner') then
    return false;
  end if;
  if res -> 'reason' = '"score"' then
    -- Areas and komi bound the margin: no side has more than the board.
    if not public.record_half(res -> 'margin') or (res ->> 'margin')::numeric <= 0
      or (res ->> 'margin')::numeric > board * board + abs(komi) then
      return false;
    end if;
  elsif res -> 'reason' = '"resign"' then
    if jsonb_typeof(res -> 'margin') is distinct from 'null' or jsonb_array_length(c -> 'dead') > 0 then
      return false;
    end if;
  else
    return false;
  end if;

  m := r -> 'meta';
  if jsonb_typeof(m) is distinct from 'object' or not public.record_keys(m, '{player,mode,onlineGame,opponent,you,handicap,rating,coached,tookBack,moveTimes,takebacks,utcOffset,app,install,bot}')
    or jsonb_typeof(m -> 'mode') is distinct from 'string' or (m ->> 'mode') not in ('bot', 'face_to_face', 'online') then
    return false;
  end if;
  -- The owner's account id: absent for a game played signed out, always there online.
  if m ? 'player' and (jsonb_typeof(m -> 'player') <> 'string' or (m ->> 'player') !~ uuid_pattern) then
    return false;
  end if;
  if m ->> 'mode' = 'online' then
    if not m ? 'player'
      or jsonb_typeof(m -> 'onlineGame') is distinct from 'string' or (m ->> 'onlineGame') !~ uuid_pattern
      or jsonb_typeof(m -> 'opponent') is distinct from 'string' or (m ->> 'opponent') !~ uuid_pattern
      or m -> 'opponent' = m -> 'player' then
      return false;
    end if;
  elsif m ? 'onlineGame' or m ? 'opponent' then
    return false;
  end if;
  if m ->> 'mode' = 'face_to_face' then
    if jsonb_typeof(m -> 'you') is distinct from 'null' then
      return false;
    end if;
  elsif jsonb_typeof(m -> 'you') is distinct from 'string' or not colours @> jsonb_build_array(m -> 'you') then
    return false;
  end if;
  -- Up to five stones on 9×9 and nine on larger boards, each on its point.
  if coalesce(public.record_int(m -> 'handicap') not between 0 and (case when board < 13 then 5 else 9 end), true) then
    return false;
  end if;
  handicap := public.record_int(m -> 'handicap');
  if c #> '{setup,black}' is distinct from public.record_handicap_stones(board, handicap) then
    return false;
  end if;
  if m ? 'rating' and not (
    jsonb_typeof(m -> 'rating') = 'object' and public.record_keys(m -> 'rating', '{before,after,opponent}')
    and public.record_rating(m #> '{rating,before}') and public.record_rating(m #> '{rating,after}')
    and public.record_rating(m #> '{rating,opponent}')
  ) then
    return false;
  end if;
  -- A game played with the Coach moved no rating.
  if m ? 'coached' and (m -> 'coached' is distinct from 'true'::jsonb or m ? 'rating') then
    return false;
  end if;
  -- Nor did a game against the bot in which the owner took a move back.
  if m ? 'tookBack' and (m -> 'tookBack' is distinct from 'true'::jsonb or m ? 'rating' or m ->> 'mode' <> 'bot') then
    return false;
  end if;
  -- When each move was made, in milliseconds from the first: one per move, never going back.
  if m ? 'moveTimes' then
    if jsonb_typeof(m -> 'moveTimes') is distinct from 'array' or jsonb_array_length(m -> 'moveTimes') = 0
      or jsonb_array_length(m -> 'moveTimes') <> jsonb_array_length(c -> 'moves') then
      return false;
    end if;
    if exists (
      select 1 from jsonb_array_elements(m -> 'moveTimes') with ordinality e(x, i)
      left join jsonb_array_elements(m -> 'moveTimes') with ordinality f(x, i) on f.i = e.i - 1
      where coalesce(public.record_int(e.x) not between 0 and 10000000000, true)
        or (f.x is not null and public.record_int(e.x) < public.record_int(f.x))
    ) then
      return false;
    end if;
  end if;
  -- Every move taken back, in the order made: where the game stood, the moves taken off, their times and when it was done.
  if m ? 'takebacks' then
    if m ->> 'mode' = 'online' or jsonb_typeof(m -> 'takebacks') is distinct from 'array'
      or jsonb_array_length(m -> 'takebacks') not between 1 and 10000 then
      return false;
    end if;
    for t in select value from jsonb_array_elements(m -> 'takebacks') loop
      if jsonb_typeof(t) is distinct from 'object' or not public.record_keys(t, '{from,moves,times,at}')
        or coalesce(public.record_int(t -> 'from') < 0, true)
        or not public.record_points(t -> 'moves', -1, board, 2147483647) then
        return false;
      end if;
      if jsonb_array_length(t -> 'moves') = 0 then
        return false;
      end if;
      if t ? 'times' and (
        jsonb_typeof(t -> 'times') is distinct from 'array'
        or jsonb_array_length(t -> 'times') <> jsonb_array_length(t -> 'moves')
        or exists (select 1 from jsonb_array_elements(t -> 'times') x where coalesce(public.record_int(x) not between 0 and 10000000000, true))
      ) then
        return false;
      end if;
      if t ? 'at' and coalesce(public.record_int(t -> 'at') not between 0 and 10000000000, true) then
        return false;
      end if;
    end loop;
  end if;
  -- The phone's offset from UTC in minutes.
  if m ? 'utcOffset' and coalesce(public.record_int(m -> 'utcOffset') not between -1440 and 1440, true) then
    return false;
  end if;
  -- The app and installation that played the game.
  if m ? 'app' then
    t := m -> 'app';
    if jsonb_typeof(t) is distinct from 'object' or not public.record_keys(t, '{build,variant,version,versionCode,commit}')
      or jsonb_typeof(t -> 'build') is distinct from 'string' or char_length(t ->> 'build') not between 1 and 64
      or jsonb_typeof(t -> 'variant') is distinct from 'string' or char_length(t ->> 'variant') not between 1 and 64
      or jsonb_typeof(t -> 'version') is distinct from 'string' or char_length(t ->> 'version') not between 1 and 64
      or coalesce(public.record_int(t -> 'versionCode') not between 0 and 1000000000, true)
      or (t ? 'commit' and (jsonb_typeof(t -> 'commit') is distinct from 'string' or (t ->> 'commit') !~ '^[0-9a-f]{12}(-dirty)?$')) then
      return false;
    end if;
  end if;
  if m ? 'install' and (jsonb_typeof(m -> 'install') is distinct from 'string' or char_length(m ->> 'install') not between 1 and 64) then
    return false;
  end if;
  -- Against the bot, the level and network it played.
  if m ? 'bot' then
    t := m -> 'bot';
    if m ->> 'mode' <> 'bot' or jsonb_typeof(t) is distinct from 'object' or not public.record_keys(t, '{level,net,model,steady,learned}')
      or coalesce(public.record_int(t -> 'level') not between 1 and 100, true)
      or jsonb_typeof(t -> 'net') is distinct from 'string' or char_length(t ->> 'net') not between 1 and 64 then
      return false;
    end if;
    -- A game played against the owner's own bot moved no rating.
    if t ? 'model' and (t -> 'model' is distinct from '"own"'::jsonb or m ? 'rating') then
      return false;
    end if;
    -- Steady play goes with the owner's own bot.
    if t ? 'steady' and (t -> 'steady' is distinct from 'true'::jsonb or not t ? 'model') then
      return false;
    end if;
    -- What the owner's own bot had learned from: moves, games, and the games there were, each a count.
    if t ? 'learned' then
      if not t ? 'model' or jsonb_typeof(t -> 'learned') is distinct from 'object'
        or not public.record_keys(t -> 'learned', '{decisions,games,available}')
        or coalesce(public.record_int(t #> '{learned,decisions}') not between 0 and 1000000, true)
        or coalesce(public.record_int(t #> '{learned,games}') not between 0 and 1000000, true)
        or coalesce(public.record_int(t #> '{learned,available}') not between 0 and 1000000, true) then
        return false;
      end if;
    end if;
  end if;
  return true;
end;
$$;
