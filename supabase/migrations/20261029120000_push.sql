-- Push notifications: each phone's push address, which game a member has open, and a call to the
-- `go-push` Edge Function when a move leaves the turn with the other player. Nothing here touches a
-- game's events or its hash chain.

-- One row per phone, by its push address. The phone sends it on every start, so the table can be
-- emptied or moved without losing anyone for longer than until their next start.
create table public.devices (
  token text primary key check (char_length(token) between 1 and 4096), -- compatible: a new table
  player uuid not null references public.players (id) on delete cascade,
  platform text not null check (platform in ('android', 'ios')),
  -- The app's package, e.g. Shoutan Dev's, so a push goes to the app that registered.
  package text not null check (char_length(package) between 1 and 200),
  -- The language the phone's notifications are written in.
  language text not null check (language in ('en', 'fi', 'es', 'it')),
  last_seen_at timestamptz not null default now()
);
create index devices_player on public.devices (player);

alter table public.devices enable row level security;
revoke all on public.devices from anon, authenticated; -- compatible: a new table no older app reads
grant select, delete on public.devices to authenticated;
create policy devices_read on public.devices for select to authenticated using (player = auth.uid());
create policy devices_delete on public.devices for delete to authenticated using (player = auth.uid());
create trigger devices_permanent before insert or update or delete on public.devices
  for each statement execute function public.reject_anonymous();

-- Saves this phone's push address for the signed-in member. An address another account had moves to
-- this one: it is the same phone, signed in anew. A member keeps their ten latest phones.
create function public.save_device(p_token text, p_platform text, p_package text, p_language text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_player() then
    raise exception 'not_a_player' using errcode = '28000';
  end if;
  insert into public.devices (token, player, platform, package, language, last_seen_at)
    values (p_token, auth.uid(), p_platform, p_package, p_language, now())
    on conflict (token) do update
      set player = excluded.player, platform = excluded.platform, package = excluded.package,
        language = excluded.language, last_seen_at = excluded.last_seen_at;
  delete from public.devices
    where token in (select token from public.devices where player = auth.uid() order by last_seen_at desc offset 10);
end;
$$;

-- The online game the member has on screen, while `last_seen_at` is fresh; null in Play online.
alter table public.players add column present_in uuid;

-- `touch_presence` that also says which game is open. At most one write every 10 seconds per player,
-- unless the game changed. Returns the server's clock.
create function public.be_present(p_game uuid) returns timestamptz
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_player() then
    raise exception 'not_a_player' using errcode = '28000';
  end if;
  update public.players set last_seen_at = now(), present_in = p_game
    where id = auth.uid()
      and (last_seen_at is null or last_seen_at < now() - interval '10 seconds' or present_in is distinct from p_game);
  return now();
end;
$$;

-- After a move or a pass that gives the turn to the other player, asks `go-push` to tell them. The
-- function's address and secret are in `settings` (`push_url`, `push_secret`), set by `npm run infra`;
-- without them, or without pg_net, nothing is sent. A failure here never fails the move.
create function public.notify_turn() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  address text;
  secret text;
begin
  if to_regnamespace('net') is null then
    return null;
  end if;
  select value into address from public.settings where key = 'push_url';
  select value into secret from public.settings where key = 'push_secret';
  if address is null or secret is null then
    return null;
  end if;
  begin
    perform net.http_post(
      url := address,
      body := jsonb_build_object('game', 'go', 'id', new.id),
      headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', secret)
    );
  exception when others then
    null;
  end;
  return null;
end;
$$;

create trigger games_notify_turn after update of move_count on public.games
  for each row when (new.move_count > old.move_count and new.status = 'playing' and new.to_play is distinct from old.to_play)
  execute function public.notify_turn();

alter table public.devices owner to go_owner;
alter function public.save_device(text, text, text, text) owner to go_owner;
alter function public.be_present(uuid) owner to go_owner;
alter function public.notify_turn() owner to go_owner;

revoke execute on function public.save_device(text, text, text, text), public.be_present(uuid), public.notify_turn()
  from public, anon;
revoke execute on function public.notify_turn() from authenticated; -- compatible: a new trigger function, never called by phones
grant execute on function public.save_device(text, text, text, text), public.be_present(uuid) to authenticated;
