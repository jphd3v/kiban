-- The hash of the push Edge Function's deployed source, which `npm run infra` records in `settings`
-- (`push_source`), for the release checks to compare with their checkout. They read it through the
-- reports login, which may not read `settings` itself: the push secret is there too. The hash is of
-- source the repository holds, so it tells no one anything secret.
create function public.deployed_push_source() returns text
language sql stable security definer set search_path = ''
as $$
  select value from public.settings where key = 'push_source';
$$;
