-- Go's rating is game data. Keep identity in players and attach this row by the stable player id.
create table public.player_profiles (
  id uuid primary key references public.players (id) on delete cascade,
  level text check (level in ('never', 'basics', 'beginner', 'casual', 'intermediate', 'club', 'dan')),
  rating_since timestamptz,
  rating numeric check (rating between -900 and 2900),
  rated_games int not null default 0 check (rated_games >= 0)
);

insert into public.player_profiles (id, level, rating_since, rating, rated_games)
select id, level, rating_since, rating, rated_games from public.players;

alter table public.player_profiles enable row level security;
revoke all on public.player_profiles from anon, authenticated; -- compatible: a new table no released app reads
grant select on public.player_profiles to authenticated;
create policy player_profiles_read on public.player_profiles for select to authenticated using (public.is_player());
alter table public.player_profiles owner to go_owner;

create or replace function public.refresh_rating(who uuid) returns void -- breaking-ok: Go rating moves into its game-owned profile during the schema cutover
language plpgsql security definer set search_path = ''
as $$
declare
  p record;
  moved numeric;
  n int;
begin
  select level, rating_since into p from public.player_profiles where id = who;
  if p.level is null then
    return;
  end if;
  select coalesce(sum((r.record #>> '{meta,rating,after}')::numeric - (r.record #>> '{meta,rating,before}')::numeric), 0), count(*)
    into moved, n
    from public.game_records r
    where r.player = who and r.record #> '{meta,rating}' is not null and r.ended_at >= p.rating_since;
  update public.player_profiles
    set rating = least(2900, greatest(-900, public.level_rating(p.level) + moved)), rated_games = n
    where id = who;
end;
$$;

create or replace function public.set_my_level(p_level text, p_since timestamptz) returns void -- breaking-ok: Go rating moves into its game-owned profile during the schema cutover
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_player() then
    raise exception 'not_a_player' using errcode = '28000';
  end if;
  if public.level_rating(p_level) is null or p_since is null or p_since > now() + interval '1 day' then
    raise exception 'bad_level' using errcode = '22023';
  end if;
  insert into public.player_profiles (id, level, rating_since)
    values (auth.uid(), p_level, p_since)
    on conflict (id) do update set level = excluded.level, rating_since = excluded.rating_since
      where public.player_profiles.rating_since is null or public.player_profiles.rating_since < excluded.rating_since;
  perform public.refresh_rating(auth.uid());
end;
$$;

alter function public.refresh_rating(uuid) owner to go_owner;
alter function public.set_my_level(text, timestamptz) owner to go_owner;
revoke execute on function public.refresh_rating(uuid) from public, anon, authenticated; -- breaking-ok: only the game-owned rating trigger may update profiles
grant execute on function public.set_my_level(text, timestamptz) to authenticated;
