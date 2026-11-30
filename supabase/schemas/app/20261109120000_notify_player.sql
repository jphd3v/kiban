-- Tells a player about their turn or an invitation, in any game: asks the Edge Function
-- `shoutan-push` through pg_net. A game's trigger function calls it with who to tell, who acted, the
-- game's id, the online game, what happened and the values its notification text names. The
-- function's address and secret are in `settings` (`push_url`, `push_secret`), set by `npm run infra`;
-- without them, or without pg_net, nothing is sent. A failure here never fails the move.
create function public.notify_player(
  p_player uuid, p_from uuid, p_game text, p_game_id uuid, p_kind text, p_args jsonb default '{}'
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  address text;
  secret text;
begin
  if p_player is null or p_from is null or to_regnamespace('net') is null then
    return;
  end if;
  select value into address from public.settings where key = 'push_url';
  select value into secret from public.settings where key = 'push_secret';
  if address is null or secret is null then
    return;
  end if;
  begin
    perform net.http_post(
      url := address,
      body := jsonb_build_object(
        'game', p_game, 'id', p_game_id, 'kind', p_kind, 'player', p_player, 'from', p_from, 'args', coalesce(p_args, '{}')
      ),
      headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', secret)
    );
  exception when others then
    null;
  end;
end;
$$;

-- Each game's owner role may call it (scripts/lib/schema.mjs); phones may not.
revoke execute on function public.notify_player(uuid, uuid, text, uuid, text, jsonb) from public, anon, authenticated; -- compatible: a new function, called only by games' trigger functions
