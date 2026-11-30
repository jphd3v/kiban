-- breaking-ok: the owner runs this one-time cutover after a backup and restore rehearsal; the new app uses both target schemas
do $cutover$
declare
  legacy text := current_schema();
  shared_schema constant text := 'shoutan_app';
  game_schema constant text := 'shoutan_app_go';
  shared_functions constant text[] := array[
    'is_permanent', 'is_player', 'register_player', 'register_player_with_avatar', 'rename_player',
    'set_my_avatar', 'taken_avatars', 'touch_presence', 'be_present', 'save_device',
    'save_device_with_invitations', 'reset_invitation_channel', 'limit_reports', 'reject_anonymous'
  ];
  r record;
  target text;
  definition text;
  migration_name text := '20261108130000_schema_cutover';
begin
  if to_regnamespace(shared_schema) is not null or to_regnamespace(game_schema) is not null then
    raise exception 'Target schemas already exist; refusing to split the legacy schema again';
  end if;

  execute format('create role %I nologin inherit', shared_schema || '_owner');
  execute format('create role %I nologin inherit', game_schema || '_owner');
  execute format('create role %I login noinherit', shared_schema || '_reports');
  execute format('grant %I to postgres', shared_schema || '_owner');
  execute format('grant %I to postgres', game_schema || '_owner');
  execute format('grant authenticated to %I, %I', shared_schema || '_owner', game_schema || '_owner');

  execute format('create schema %I authorization %I', shared_schema, shared_schema || '_owner');
  execute format('create schema %I authorization %I', game_schema, game_schema || '_owner');
  execute format('grant usage on schema %I to authenticated, service_role, %I', shared_schema, game_schema || '_owner');
  execute format('grant usage on schema %I to authenticated, service_role', game_schema);
  execute format('grant usage, create on schema %I to %I', shared_schema, shared_schema || '_owner');
  execute format('grant usage, create on schema %I to %I', game_schema, game_schema || '_owner');

  execute format('alter table %I.settings set schema %I', legacy, shared_schema);
  execute format('alter table %I.players set schema %I', legacy, shared_schema);
  execute format('alter table %I.reports set schema %I', legacy, shared_schema);
  execute format('alter table %I.releases set schema %I', legacy, shared_schema);
  execute format('alter table %I.devices set schema %I', legacy, shared_schema);
  execute format('alter table %I.games set schema %I', legacy, game_schema);
  execute format('alter table %I.game_events set schema %I', legacy, game_schema);
  execute format('alter table %I.game_records set schema %I', legacy, game_schema);
  execute format('alter table %I.player_profiles set schema %I', legacy, game_schema);
  execute format(
    'alter table %I.players drop column level, drop column rating_since, drop column rating, drop column rated_games', -- breaking-ok: copied to the Go profile table before the cutover
    shared_schema
  );

  for r in
    select p.oid, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = legacy and p.prokind = 'f'
  loop
    target := case when r.proname = any(shared_functions) then shared_schema else game_schema end;
    execute format('alter function %s set schema %I', r.oid::regprocedure, target);
  end loop;

  for r in
    select p.oid, p.proname, n.nspname as schema_name
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in (shared_schema, game_schema) and p.prokind = 'f'
  loop
    target := r.schema_name;
    definition := pg_get_functiondef(r.oid);
    definition := regexp_replace(definition, '(^|[^[:alnum:]_])' || legacy || '\.', '\1' || target || '.', 'g');
    if target = game_schema then
      definition := replace(definition, game_schema || '.is_permanent', shared_schema || '.is_permanent');
      definition := replace(definition, game_schema || '.is_player', shared_schema || '.is_player');
      definition := replace(definition, game_schema || '.settings', shared_schema || '.settings');
      definition := replace(definition, game_schema || '.players', shared_schema || '.players');
      if r.proname in ('refresh_rating', 'set_my_level') then
        definition := replace(definition, shared_schema || '.players', game_schema || '.player_profiles');
      end if;
      definition := replace(
        definition,
        'not exists (select 1 from ' || shared_schema || '.players where id = p_player)',
        'not ' || shared_schema || '.player_exists(p_player)'
      );
      definition := replace(
        definition,
        'select value into address from ' || shared_schema || '.settings where key = ''push_url'';',
        'select config.push_url into address from ' || shared_schema || '.push_settings() config;'
      );
      definition := replace(
        definition,
        'select value into secret from ' || shared_schema || '.settings where key = ''push_secret'';',
        'select config.push_secret into secret from ' || shared_schema || '.push_settings() config;'
      );
    end if;
    execute definition;
  end loop;

  for r in
    select p.oid, n.nspname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in (shared_schema, game_schema) and p.prokind = 'f'
  loop
    target := case when r.nspname = shared_schema then shared_schema || '_owner' else game_schema || '_owner' end;
    execute format('alter function %s owner to %I', r.oid::regprocedure, target);
  end loop;

  execute format('alter table %I.players owner to %I', shared_schema, shared_schema || '_owner');
  execute format('alter table %I.settings owner to %I', shared_schema, shared_schema || '_owner');
  execute format('alter table %I.reports owner to %I', shared_schema, shared_schema || '_owner');
  execute format('alter table %I.releases owner to %I', shared_schema, shared_schema || '_owner');
  execute format('alter table %I.devices owner to %I', shared_schema, shared_schema || '_owner');
  execute format('alter table %I.games owner to %I', game_schema, game_schema || '_owner');
  execute format('alter table %I.game_events owner to %I', game_schema, game_schema || '_owner');
  execute format('alter table %I.game_records owner to %I', game_schema, game_schema || '_owner');
  execute format('alter table %I.player_profiles owner to %I', game_schema, game_schema || '_owner');

  execute format('grant select on %I.players, %I.releases to authenticated', shared_schema, shared_schema);
  execute format('grant select on %I.player_profiles, %I.games, %I.game_events, %I.game_records to authenticated', game_schema, game_schema, game_schema, game_schema);
  execute format('grant select, update (status, notes) on %I.reports to %I', shared_schema, shared_schema || '_reports');
  execute format('drop policy reports_read on %I.reports', shared_schema); -- breaking-ok: replace the old Go reports role with the shared reports role
  execute format('drop policy reports_update on %I.reports', shared_schema); -- breaking-ok: replace the old Go reports role with the shared reports role
  execute format('create policy reports_read on %I.reports for select to %I using (true)', shared_schema, shared_schema || '_reports');
  execute format('create policy reports_update on %I.reports for update to %I using (true) with check (true)', shared_schema, shared_schema || '_reports');

  execute format($sql$
    create function %I.player_exists(who uuid) returns boolean
    language sql stable security definer set search_path = ''
    as 'select exists (select 1 from %I.players where id = who)'
  $sql$, shared_schema, shared_schema);
  execute format($sql$
    create function %I.push_settings() returns table(push_url text, push_secret text)
    language sql stable security definer set search_path = ''
    as 'select max(value) filter (where key = ''push_url''), max(value) filter (where key = ''push_secret'') from %I.settings'
  $sql$, shared_schema, shared_schema);
  execute format('alter function %I.player_exists(uuid) owner to %I', shared_schema, shared_schema || '_owner');
  execute format('alter function %I.push_settings() owner to %I', shared_schema, shared_schema || '_owner');
  execute format('revoke execute on function %I.player_exists(uuid) from public, anon, authenticated', shared_schema);
  execute format('grant execute on function %I.is_player(), %I.player_exists(uuid), %I.push_settings() to %I', shared_schema, shared_schema, shared_schema, game_schema || '_owner');
  execute format('revoke execute on function %I.push_settings() from public, anon, authenticated', shared_schema); -- compatible: game functions call it through their owner role
  execute format('grant execute on function %I.push_settings() to %I', shared_schema, game_schema || '_owner');
  execute format('create table %I.applied_migrations (name text primary key, applied_at timestamptz not null default now())', shared_schema);
  execute format('create table %I.applied_migrations (name text primary key, applied_at timestamptz not null default now())', game_schema);
  execute format('alter table %I.applied_migrations enable row level security', shared_schema);
  execute format('alter table %I.applied_migrations enable row level security', game_schema);
  execute format('revoke all on %I.applied_migrations from anon, authenticated', shared_schema);
  execute format('revoke all on %I.applied_migrations from anon, authenticated', game_schema);
  if to_regclass(format('%I.applied_migrations', legacy)) is not null then
    execute format('insert into %I.applied_migrations select * from %I.applied_migrations', shared_schema, legacy);
    execute format('insert into %I.applied_migrations select * from %I.applied_migrations', game_schema, legacy);
  end if;
  if to_regclass(format('%I.applied_migrations', legacy)) is null
    and to_regclass('supabase_migrations.schema_migrations') is not null then
    execute format('insert into %I.applied_migrations (name) select version || ''_'' || name from supabase_migrations.schema_migrations on conflict do nothing', shared_schema);
    execute format('insert into %I.applied_migrations (name) select version || ''_'' || name from supabase_migrations.schema_migrations on conflict do nothing', game_schema);
  end if;
  execute format('insert into %I.applied_migrations (name) values (%L) on conflict do nothing', shared_schema, migration_name);
  execute format('insert into %I.applied_migrations (name) values (%L) on conflict do nothing', game_schema, migration_name);
  execute format('grant usage on schema %I to %I', shared_schema, shared_schema || '_reports');
  execute format('grant usage on schema %I to %I', game_schema, shared_schema || '_reports');
  execute format('grant select on %I.applied_migrations to %I', shared_schema, shared_schema || '_reports');
  execute format('grant select on %I.applied_migrations to %I', game_schema, shared_schema || '_reports');
  execute format('create policy reports_read on %I.applied_migrations for select to %I using (true)', shared_schema, shared_schema || '_reports');
  execute format('create policy reports_read on %I.applied_migrations for select to %I using (true)', game_schema, shared_schema || '_reports');
  if legacy <> 'public' then
    execute format('drop schema %I cascade', legacy);
    revoke authenticated from go_owner;
    revoke go_owner from postgres;
    begin
      drop role go_owner;
    exception when dependent_objects_still_exist then
      null;
    end;
    alter role go_reports nologin;
    execute format('revoke all on schema %I from go_reports', shared_schema);
    execute format('revoke all on schema %I from go_reports', game_schema);
    execute format('revoke all on all tables in schema %I from go_reports', shared_schema);
    execute format('revoke all on all tables in schema %I from go_reports', game_schema);
    begin
      drop role go_reports;
    exception when dependent_objects_still_exist then
      null;
    end;
  end if;
end
$cutover$;

