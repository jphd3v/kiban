-- Existing shared animals remain valid; only a changed choice must be unclaimed.
create or replace function public.set_my_avatar(p_avatar text) returns void -- compatible: keeps existing choices and the released RPC; conflicting new choices return avatar_taken.
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_player() then
    raise exception 'not_a_player' using errcode = '28000';
  end if;
  if p_avatar is not null and char_length(p_avatar) not between 1 and 16 then
    raise exception 'bad_avatar' using errcode = '22023';
  end if;
  -- Serialize claims before reading, including two phones choosing the same free animal.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('public.players.avatar', 0));
  if p_avatar is not distinct from (select avatar from public.players where id = auth.uid()) then
    return;
  end if;
  if p_avatar is not null and exists (select 1 from public.players where avatar = p_avatar and id <> auth.uid()) then
    raise exception 'avatar_taken' using errcode = '23505';
  end if;
  update public.players set avatar = p_avatar, updated_at = now() where id = auth.uid();
end;
$$;

-- A refused animal leaves the newcomer outside the family, still able to finish the welcome.
create function public.register_player_with_avatar(p_name text, p_family_code text, p_avatar text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('public.players.avatar', 0));
  perform public.register_player(p_name, p_family_code);
  perform public.set_my_avatar(p_avatar);
end;
$$;

create function public.taken_avatars() returns text[]
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_player() then
    raise exception 'not_a_player' using errcode = '28000';
  end if;
  return array(select distinct avatar from public.players where id <> auth.uid() and avatar is not null order by avatar);
end;
$$;

alter function public.register_player_with_avatar(text, text, text) owner to go_owner;
alter function public.taken_avatars() owner to go_owner;
revoke all on function public.register_player_with_avatar(text, text, text), public.taken_avatars() from public, anon;
grant execute on function public.register_player_with_avatar(text, text, text), public.taken_avatars() to authenticated;
