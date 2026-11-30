-- The finished games of every game but Go (`src/results/finished.ts`, `docs/records.md`): games
-- against the bot and face to face, which only the phone saw. Each is kept exactly as the phone sent
-- it, unknown fields included, so a later app reads it back whole, and belongs to the player who
-- sent it: only they read it back, on another phone or after a reinstall. Online games are not sent;
-- the game's own tables keep them. Go keeps its own records, which its rating is worked out from.
create table public.game_records (
  -- Made on the phone when the game started.
  id uuid primary key,
  player uuid not null references public.players (id) on delete cascade,
  -- The game's id in the registry.
  game text not null check (game ~ '^[a-z][a-z0-9_]{0,31}$'),
  record jsonb not null,
  ended_at timestamptz not null,
  app_version text not null check (char_length(app_version) <= 40),
  uploaded_at timestamptz not null default now()
);
create index game_records_uploaded_idx on public.game_records (player, uploaded_at, id);

alter table public.game_records enable row level security;
revoke all on public.game_records from anon, authenticated; -- compatible: a new table no installed app reads

-- Whether `r` is a record `who` may keep: the fields every format has (`format`, `id`, `game`,
-- `endedAt`) well formed, and no seat naming another player or account. Anything else the record
-- holds is the app's, and kept as it is.
create function public.valid_game_record(r jsonb, who uuid) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  seat jsonb;
begin
  if jsonb_typeof(r) is distinct from 'object'
    or jsonb_typeof(r -> 'format') is distinct from 'number' or (r ->> 'format') !~ '^[1-9][0-9]{0,5}$'
    or jsonb_typeof(r -> 'id') is distinct from 'string'
    or (r ->> 'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or jsonb_typeof(r -> 'game') is distinct from 'string' or (r ->> 'game') !~ '^[a-z][a-z0-9_]{0,31}$'
    or jsonb_typeof(r -> 'endedAt') is distinct from 'string'
    or (r ->> 'endedAt') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z$' then
    return false;
  end if;
  if r ? 'seats' then
    if jsonb_typeof(r -> 'seats') is distinct from 'object' then
      return false;
    end if;
    for seat in select value from jsonb_each(r -> 'seats') loop
      if jsonb_typeof(seat) = 'object' and (
        (seat ? 'player' and seat ->> 'player' is distinct from who::text)
        or (seat ? 'account' and seat ->> 'account' is distinct from who::text)
      ) then
        return false;
      end if;
    end loop;
  end if;
  return true;
exception
  when others then
    return false;
end;
$$;

-- Keeps one finished game of the player who sends it. Sending it again changes nothing; a record
-- another player keeps under the same id is refused.
create function public.keep_record(p jsonb, version text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  done int;
begin
  if not public.is_player() then
    raise exception 'not_a_player' using errcode = '28000';
  end if;
  if octet_length(p::text) > 262144 or version is null or char_length(version) > 40
    or not public.valid_game_record(p, auth.uid()) then
    raise exception 'bad_game' using errcode = '22023';
  end if;
  insert into public.game_records (id, player, game, record, ended_at, app_version)
  values ((p ->> 'id')::uuid, auth.uid(), p ->> 'game', p, (p ->> 'endedAt')::timestamptz, version)
  on conflict (id) do nothing;
  get diagnostics done = row_count;
  if done = 0 and not exists (select 1 from public.game_records where id = (p ->> 'id')::uuid and player = auth.uid()) then
    raise exception 'not_your_game' using errcode = '28000';
  end if;
end;
$$;

-- The player's own records kept after a point, oldest first, a page at a time: the phone passes the
-- last one it has (`uploaded_at`, `id`), or null for everything.
create function public.my_records(p_after timestamptz, p_after_id uuid, p_limit int)
returns table (id uuid, record jsonb, uploaded_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.record, r.uploaded_at
  from public.game_records r
  where public.is_player() and r.player = auth.uid()
    and (p_after is null or (r.uploaded_at, r.id) > (p_after, coalesce(p_after_id, '00000000-0000-0000-0000-000000000000'::uuid)))
  order by r.uploaded_at, r.id
  limit least(greatest(coalesce(p_limit, 100), 1), 200)
$$;

revoke execute on function public.valid_game_record(jsonb, uuid), public.keep_record(jsonb, text),
  public.my_records(timestamptz, uuid, int) from public, anon, authenticated; -- compatible: new functions, granted below
grant execute on function public.keep_record(jsonb, text), public.my_records(timestamptz, uuid, int) to authenticated;
