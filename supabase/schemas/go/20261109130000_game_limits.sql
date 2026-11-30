-- Go's limits on open games and on a game's events come from the shared schema, which every game
-- uses: the same limits, raising the same errors.
create or replace trigger games_open_limit before insert on public.games
  for each row execute function shoutan_app.limit_open_games('10');
create or replace trigger game_events_limit before insert on public.game_events
  for each row execute function shoutan_app.limit_game_events('2000');

drop function public.limit_open_games(); -- compatible: a trigger function nothing calls any more; phones never could
drop function public.limit_game_events(); -- compatible: a trigger function nothing calls any more; phones never could
