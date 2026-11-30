-- A player in a game can put it away from the lobby, for both players. A move or a change of phase
-- brings it back. Older apps don't read the column and keep listing the game.
alter table public.games add column put_away_at timestamptz; -- compatible: nullable, and older apps select named columns

create function public.put_away_game(p_game uuid, p_away boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  g public.games;
begin
  select * into g from public.games where id = p_game for update;
  if g.id is null or auth.uid() is null or auth.uid() not in (g.black, g.white) then
    raise exception 'not_your_game' using errcode = '42501';
  end if;
  update public.games set put_away_at = case when p_away then now() end where id = p_game;
end;
$$;

create function public.bring_back_put_away_game() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.put_away_at := null;
  return new;
end;
$$;

create trigger games_bring_back before update of move_count, status on public.games
  for each row when (new.move_count is distinct from old.move_count or new.status is distinct from old.status)
  execute function public.bring_back_put_away_game();

alter function public.put_away_game(uuid, boolean) owner to go_owner;
alter function public.bring_back_put_away_game() owner to go_owner;
revoke execute on function public.put_away_game(uuid, boolean), public.bring_back_put_away_game() from public, anon;
revoke execute on function public.bring_back_put_away_game() from authenticated; -- compatible: trigger function is not called by phones
grant execute on function public.put_away_game(uuid, boolean) to authenticated;
