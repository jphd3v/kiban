-- Go's turn and invitation notifications go through the shared `shoutan_app.notify_player`, which
-- every game uses. The triggers and when they fire stay as they were.
create or replace function public.notify_turn() returns trigger -- compatible: same trigger, same name; only where the request goes changes
language plpgsql security definer set search_path = ''
as $$
begin
  perform shoutan_app.notify_player(
    case new.to_play when 'black' then new.black else new.white end,
    case new.to_play when 'black' then new.white else new.black end,
    'go', new.id, 'turn', jsonb_build_object('size', new.size)
  );
  return null;
end;
$$;

create or replace function public.notify_invitation() returns trigger -- compatible: same trigger, same name; only where the request goes changes
language plpgsql security definer set search_path = ''
as $$
begin
  perform shoutan_app.notify_player(new.invited, new.created_by, 'go', new.id, 'invitation', jsonb_build_object('size', new.size));
  return null;
end;
$$;
