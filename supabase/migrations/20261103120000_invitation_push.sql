-- Phones mark support only after creating the invitation channel. Old versions keep saving their
-- address through save_device, which clears that mark when an installation is downgraded.
alter table public.devices add column invitations boolean not null default false; -- compatible: existing phones do not receive invitations until upgraded

create function public.reset_invitation_channel() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.invitations := false;
  return new;
end;
$$;

create trigger devices_reset_invitation_channel before update of last_seen_at on public.devices
  for each row execute function public.reset_invitation_channel();

create function public.save_device_with_invitations(p_token text, p_platform text, p_package text, p_language text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.save_device(p_token, p_platform, p_package, p_language);
  update public.devices set invitations = true where token = p_token and player = auth.uid();
end;
$$;

create function public.notify_invitation() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  address text;
  secret text;
begin
  if to_regnamespace('net') is null then return null; end if;
  select value into address from public.settings where key = 'push_url';
  select value into secret from public.settings where key = 'push_secret';
  if address is null or secret is null then return null; end if;
  begin
    perform net.http_post(
      url := address,
      body := jsonb_build_object('game', 'go', 'id', new.id, 'kind', 'invitation'),
      headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', secret)
    );
  exception when others then null;
  end;
  return null;
end;
$$;

create trigger games_notify_invitation after update of invited on public.games
  for each row when (old.invited is null and new.invited is not null and new.status = 'open')
  execute function public.notify_invitation();

alter function public.reset_invitation_channel() owner to go_owner;
alter function public.save_device_with_invitations(text, text, text, text) owner to go_owner;
alter function public.notify_invitation() owner to go_owner;
revoke execute on function public.reset_invitation_channel(), public.save_device_with_invitations(text, text, text, text), public.notify_invitation() from public, anon;
revoke execute on function public.reset_invitation_channel(), public.notify_invitation() from authenticated; -- compatible: trigger functions are not called by phones
grant execute on function public.save_device_with_invitations(text, text, text, text) to authenticated;
