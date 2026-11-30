-- Limits every game's online play shares, as trigger functions a game attaches to its own tables,
-- each with its limit as the trigger's argument. They run with the rights of whoever writes the
-- row (a game's own security-definer function), so they read that game's tables with no rights of
-- their own here.

-- At most `max` open games per creator in the game's `games` table (`created_by`, `status`), so no
-- one clutters the lobby.
create function public.limit_open_games() returns trigger
language plpgsql set search_path = ''
as $$
declare
  open_games bigint;
begin
  execute format('select count(*) from %I.%I where created_by = $1 and status = ''open''', tg_table_schema, tg_table_name)
    into open_games using new.created_by;
  if open_games >= tg_argv[0]::int then
    raise exception 'too_many_open_games' using errcode = '54000';
  end if;
  return new;
end;
$$;

-- At most `max` events in one game's log (each event's number `n`), which every phone replays.
create function public.limit_game_events() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.n > tg_argv[0]::int then
    raise exception 'game_too_long' using errcode = '54000';
  end if;
  return new;
end;
$$;

-- Each game's owner role may attach them (scripts/lib/schema.mjs); phones may not call them.
revoke execute on function public.limit_open_games(), public.limit_game_events() from public, anon, authenticated; -- compatible: new trigger functions, never called by phones
