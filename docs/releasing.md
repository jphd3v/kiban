# Hosting and releases

Kiban lives in two places besides the phones: a Supabase project, which it may share with other apps, and the private GitHub repository. In a shared project it owns only its namespaces: `shoutan_app` for family identity and shared app services, and `shoutan_app_<game>` for each game's games, records and ratings. The names come from Shoutan, the Go-only app that came first, and stay, since renaming a schema would cut off installed phones. The roles are `shoutan_app_owner`, `shoutan_app_<game>_owner` and `shoutan_app_reports`. `npm run infra` never creates, replaces or deletes a shared project. Without `SUPABASE_PROJECT_REF` it creates and manages a project of its own instead.

Kiban has three builds. Each has its own package ID, so they install side by side, and each keeps its own games, settings and login on the phone. Kiban Dev is the next version of Kiban. Both use the same schemas, so they play each other online, and the same e-mail is the same player in both.

| Build       | Android package                | Database schema                     |
| ----------- | ------------------------------ | ----------------------------------- |
| Kiban Local | `io.github.jphd3v.kiban.local` | `public` on the local Docker stack  |
| Kiban Dev   | `io.github.jphd3v.kiban.dev`   | `shoutan_app`, `shoutan_app_<game>` |
| Kiban       | `io.github.jphd3v.kiban`       | `shoutan_app`, `shoutan_app_<game>` |

`app.config.ts` lists the apps in `BUILDS`, each with its games, name, package, icon, link scheme and whether it has push, and `APP_BUILD` picks one; Kiban, with every game, is the only one. An app may hold fewer games and still opens on the Games screen, so one game can become an app of its own again by adding it to `BUILDS`. Shoutan (`io.github.jphd3v.shoutan`), Go alone, is retired: its Google Play listing, package and signing key are kept, unused, in case it is published again. `npm run build:local` builds Kiban Local (`dist/kiban-local-*.apk`); `npm run build:dev` and `npm run build:prod` build the hosted ones, and `npm run release:play` sends Kiban to Google Play from your own computer ([Google Play](#google-play)).

The app opens into offline play, which needs no account. Online play and feedback need a login: the player signs in with a code sent by e-mail, with no password and no anonymous users, then joins once with a name and the family code. Losing the connection leaves offline play working. Clearing the app's data signs the phone out, and signing in with the same e-mail brings back the player and their online games.

## Setting up the hosting

Everything hosted is described by one file outside the repository, `~/.config/kiban/infra.env`, and built by one command:

1. Copy `infra/infra.env.example` to `~/.config/kiban/infra.env` and fill it in. Each field says where its value comes from. Only one needs a website: a Supabase access token.
2. Restore Kiban's signing key from your backup. For the very first setup, `npm run infra` prints the `keytool` command that creates one.
3. Run `gh auth login`, then `npm run infra -- --plan` to see what would change, and `npm run infra` to do it.

`npm run infra` creates or repairs, in this order:

- **Supabase.** The shared `shoutan_app` schema and each hosted game's (`shoutan_app_go`, `shoutan_app_gomoku`, `shoutan_app_mill`, `shoutan_app_chess`, `shoutan_app_xiangqi`, `shoutan_app_checkers`, `shoutan_app_reversi`) with their routed migrations, their place in the exposed schemas, the family code and the `shoutan_app_reports` password, and it checks that the reports login can read every migration ledger. Sign-in settings are project-wide: it turns anonymous sign-ins off, keeps e-mail sign-in on, allows each app's redirect (`kiban://sign-in`) and adds the one-time code to the magic-link and confirmation e-mails, keeping any links another app relies on. E-mails need the project's own mail server, set in the dashboard. In own-project mode it also creates the project.
- **Local settings.** `.env.dev.local`, `.env.prod.local`, `.env.signing.kiban.local` (Kiban's key) and `~/.config/kiban/reports.env`, all readable only by you.
- **GitHub.** The repository (created private if missing), `origin`, `main` if the repository is empty, the issue labels and the one Actions secret, the reports login for `Sync reports to issues`.
- **Claude Code.** `.claude/settings.local.json`, which hides your secrets from agents.

You can run it any number of times. On an unchanged deployment it says "Everything was already in place". On the released app's project, which still has the legacy `go` schema, it stops and asks for the one-time cutover, `npm run infra -- --split`; [The cutover](#the-cutover) has the steps. Later runs repair only Kiban's exact schemas. Dropping an app schema deletes its data, and free Supabase projects have no backups. A missing shared project is never recreated. Keep a copy of the filled-in `infra.env` and the signing key somewhere safe outside the machine, such as a password manager.

The project's sign-in e-mails are shared with the other apps in it. Each app's code requests carry its own redirect, `<scheme>://sign-in` (`kiban://sign-in`), so the templates give each its own text with `{{ if eq .RedirectTo "kiban://sign-in" }}`, and keep the other apps' text in the `else` part. `supabase/templates/` holds the magic-link and confirmation templates in that shape, and `supabase/config.toml` their subjects. The local stack uses them as they are. For a hosted project, paste them into the dashboard's e-mail templates, writing each subject's `\"` as a plain `"` (the backslashes are TOML's), and put another app's own text in the `else` parts. A redirect missing from the project's allowed list is replaced by the site URL, so every e-mail then takes the `else` text. `npm run infra` leaves templates that already contain the code as they are.

`npm run status` checks the hosted side without the dashboard. It is read-only and uses the same token: project health, sign-in settings and the mail server, the exposed schemas, whether both app schemas are exposed, the applied migrations in each, how many players, games and reports there are, the newest reports and recent database errors. Each problem comes with the step that fixes it. A listed schema that doesn't exist breaks the whole Data API (`PGRST002`). `npm run status -- --restart` restarts the project.

`npm run setup` is the developer's side: from a fresh clone it installs the dependencies, starts the local Supabase stack and runs `verify`.

## Who can do what

| Who                            | How                                                     | Can                                                                                                                                                               | Cannot                                                                                                                    |
| ------------------------------ | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| A phone                        | publishable key and e-mail login                        | Once in the family: read the family's players and every game's games and events, act through the game functions, keep and read back its own records, send reports | Anything while anonymous or outside the family; read reports, family codes or the migration ledger; write tables directly |
| Game functions                 | run as `shoutan_app_go_owner` (security definer)        | Own and change Go's tables, call shared membership and push-settings functions, and inherit a signed-in phone's auth permissions                                  | Log in; reach anything a phone couldn't                                                                                   |
| Report polling, release checks | `shoutan_app_reports` login (`GO_REPORTS_DATABASE_URL`) | Read reports, set their status and notes, read both migration ledgers                                                                                             | Read players, games, events or family codes; change a report's text; anything outside Shoutan                             |
| The owner                      | SQL editor, dashboard                                   | Everything                                                                                                                                                        | Nothing is off limits                                                                                                     |

Nothing in this repository uses the project's secret key. `npm run test:schema` checks these boundaries, including that the reports login cannot read another app's tables.

## Keeping other projects safe

The GitHub and Supabase accounts may hold other projects. Everything Go owns is namespaced. The Supabase credential an agent holds is limited to Go. On GitHub, agents use your own `gh` login, so they could reach your other repositories too:

| Account  | Go's namespace                                                                                                               | What an agent holds             | What it can't reach                                                                      |
| -------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------- |
| GitHub   | one repository, its labels and Actions secrets                                                                               | your `gh` login                 | whatever your login can't                                                                |
| Supabase | schemas `shoutan_app`, `shoutan_app_<game>` and roles `shoutan_app_owner`, `shoutan_app_<game>_owner`, `shoutan_app_reports` | the `shoutan_app_reports` login | players, games, family codes, other schemas, the project's secret key, the account token |

`npm run infra` uses your own Supabase token and `gh` login, and refuses to run inside an agent session. Agents never read `infra.env` or the signing key; how the machine keeps them out of reach is part of its own setup, not this repository.

## Database changes

The one-time cutover upgrades the legacy `go` schema to the released app's last migration and then, in the same transaction, moves family identity and services to `shoutan_app`, and Go's games, events, finished records and `player_profiles` to `shoutan_app_go`. It copies ratings before removing their old columns, moves the existing data, installs narrow cross-schema functions, and removes the legacy `go` schema. There is no compatibility layer: from the cutover until phones update, the released app can't reach the family's games, so release the app that uses both schemas right after it.

After the cutover, `supabase/migrations/` is frozen history. A new migration goes in `supabase/schemas/app/` (the shared schema) or `supabase/schemas/<game>/` (that game's), named `<timestamp>_<what>.sql` and written against `public` like the history. `npm run infra` installs each schema's migrations in one transaction, and `npm run db:local` does the same for the local stack, after `npx supabase db reset` (`test:db` and `test:online` run it themselves). The installer creates a game's schema, its owner role and its ledger with its first migration; add the schema to `schemas` in `supabase/config.toml`. The local stack gets every game in `src/games/ids.json`; the hosted project only those in `supabase/hosted-games.json`, the games of the released apps, so a game no released app holds stays out of `npm run infra`. A hosted build of an app holding a game missing there fails at config time. `docs/games.md` has the whole checklist for a game's online play. Every schema keeps an applied-migration ledger (`scripts/lib/schema.mjs`; `node scripts/schema-sql.mjs <schema>` prints the SQL). Keep migrations additive for released clients. Never run the local `public` migrations or `supabase db push` against the hosted project.

`npm run release:play` refuses to build when the hosted schema lacks a migration, or when the push Edge Function deployed isn't the checkout's (`scripts/check-hosted-schema.mjs`: it compares the hash of `supabase/functions/shoutan-push/` with the one `npm run infra` records, read through `deployed_push_source()`, since the reports login may not read the push secret beside it). The commit guard refuses statements that can break installed apps: drops and renames, new constraints, `set not null`, revokes from `authenticated`, data updates and deletes, and replacing a function an earlier migration defined. A line can say why it is safe with `-- compatible: <reason>` or `-- breaking-ok: <reason>`. New shared tables and functions must belong to `shoutan_app_owner`, and a game's to `shoutan_app_<game>_owner`, or `test:schema` fails.

The hosted install starts from `20261024120000_go`, written before the app had users. The cutover applies the legacy migration names `go` lacks before it moves anything, and `npm run infra` then installs each schema's folder. Do not drop either schema to repair migration drift; run `npm run infra` and inspect its report.

### The cutover

The cutover can't be undone by code: it removes the `go` schema and the rating columns, so the only way back is the backup. Run it when the family isn't playing, say in the evening, and release the new app straight after. Tell the family beforehand. Play's internal testing reaches phones within hours and automatic updates within about a day, and until a phone updates, online play in the released app shows as not set up (offline play and reports waiting to be sent are unaffected).

1. **Back up `go`.** In the dashboard, Connect, copy the session pooler's connection string, then dump the schema with a `pg_dump` of the server's major version (17; the local stack's container has one):

   ```sh
   docker exec supabase_db_kiban pg_dump '<session pooler URL>' -n go > go-backup.sql
   ```

   Keep the file with the password manager's copies, not in the repository. Sign-in accounts live in `auth`, which the cutover leaves alone.

2. **Rehearse the restore and the cutover.** `npm run rehearse:cutover -- go-backup.sql` restores the backup into the local stack, splits it and installs the later migrations as the hosted run will, checks that every row, player, game, rating and ledger entry arrived and that every online game still replays, then rolls back. Don't go on until it passes.
3. **Plan.** `npm run infra -- --plan` should say it would split `go`, and list nothing else you don't expect.
4. **Cut over.** `npm run infra -- --split`, with `GO_FCM_KEY_FILE` set. It stops the Data API serving `go`, which starts the outage for released phones, then upgrades and splits `go` in one transaction, so a failure leaves `go` as it was (expose it again in the dashboard's API settings). It goes on to install both schemas' folders, expose them, deploy `shoutan-push` and remove `go-push`. Notes for moves in the few seconds between the split and the push switch-over are lost. From here, phones with the released app can't reach their games until they update.
5. **Release.** `npm run release:play` to internal testing (it refuses to build before the cutover), and install it on a phone.
6. **Check against the hosted project.** `npm run status` shows both schemas exposed and every migration applied. On the phone: sign in; an old game opens and replays without a "games disagree" stop; a move sends a notification to the other phone, and tapping it opens the game; ratings and finished-game records are as before. Then promote the release, and close the cutover's issues.

**Rolling back**, if a check fails before family phones have the new app. Everything played since the cutover is lost.

1. In the SQL editor: `drop schema shoutan_app_go cascade; drop schema shoutan_app cascade;`, then recreate the roles the cutover removed: `create role go_owner nologin inherit; grant authenticated to go_owner; grant go_owner to postgres; create role go_reports login noinherit;` (skip any that exist). Drop the roles the cutover created, so a second `--split` can create them again: `drop owned by shoutan_app_go_owner, shoutan_app_owner, shoutan_app_reports; drop role shoutan_app_go_owner, shoutan_app_owner, shoutan_app_reports;`.
2. Restore the backup in one transaction: `docker exec -i supabase_db_kiban psql '<session pooler URL>' -1 -v ON_ERROR_STOP=1 < go-backup.sql`.
3. In the dashboard's API settings, expose `go` and remove `shoutan_app` and `shoutan_app_go`.
4. From a checkout of the released tag (`git worktree add ../shoutan-released play-339`), run its `npm run infra`: it redeploys `go-push` with its secrets and resets the reports login's password.

## Push notifications

When a move leaves the turn with the other player, Go's trigger `shoutan_app_go.notify_turn` calls the shared `shoutan_app.notify_player` with who to tell, who moved, the game (`go`), the online game and the board size. That function asks the Edge Function `shoutan-push` (`supabase/functions/shoutan-push/`) to tell them, through pg_net. Every game's triggers call the same function, and only the games' owner roles may call it. The Edge Function checks that the game's row in `shoutan_app_<game>.games` still has the status the note needs, skips a player whose phone has that game open (`players.present_in`, fresh for 60 seconds), and sends each of their phones in `shoutan_app.devices` whose app holds the game (`APP_GAMES` in `push.ts`, by package) a data-only Firebase Cloud Messaging message in the phone's language, naming the game and the online game so a tap opens it. It drops an address FCM no longer knows. Nothing about it enters a game's events. When a member asks another to play, `shoutan_app_go.notify_invitation` sends the invited member a note the same way. Invitations use their own Android notification channel; a phone receives them only after an app version that creates that channel registers its address. The server checks that the invitation is still open, and still for them, before sending. A game's notification texts live in `TEXTS` in `supabase/functions/shoutan-push/push.ts`; a game without an entry gets none.

It needs two files outside the repository, named in `infra.env`:

- `GO_GOOGLE_SERVICES_FILE`: the Firebase project's `google-services.json`, with Android apps for Kiban and Kiban Dev, and Kiban Local for the emulator; the retired Shoutan's may stay. `npm run infra` refuses a file missing Kiban or Kiban Dev. Builds take it from `GO_GOOGLE_SERVICES_FILE`; a build without it has no push. An app with `push` off in `BUILDS` never takes it: Gradle refuses a `google-services.json` that doesn't list the build's package.
- `GO_FCM_KEY_FILE`: a service account's JSON key with the Firebase Cloud Messaging API Admin role (`roles/firebasecloudmessaging.admin`, which holds `cloudmessaging.messages.create`). The similarly named "Firebase Cloud Messaging Admin" can't send.

With the key in place, `npm run infra`:

- turns on pg_net, an extension for the whole project, and the only change outside Kiban's schemas;
- sets the function's `SHOUTAN_SCHEMA` environment value, plus the secrets `SHOUTAN_FCM_KEY` and `SHOUTAN_PUSH_SECRET`;
- deploys `shoutan-push` with `verify_jwt` off (the database calls it with its own secret);
- writes `push_url` and `push_secret` into `shoutan_app.settings`, which switch the triggers on;
- then removes `go-push`, which it replaced, and the `GO_FCM_KEY`, `GO_PUSH_SECRET`, `GO_SHARED_SCHEMA` and `GO_GAME_SCHEMA` secrets only `go-push` used.

It deploys again when the function's source changes. `npm run release:play` never deploys it, so after a change to `supabase/functions/shoutan-push/`, run `npm run infra`; until then it refuses to build. Apply the invitation migration and deploy the function before releasing an app that registers the invitation channel. Without `push_url`, or without pg_net, the trigger does nothing, which is how the local stack runs. The database tests check the call with pg_net inside a rolled-back transaction; `shoutan-push` itself is tested under Jest (`src/__tests__/goPush.test.ts`) against stand-ins for the database, Google sign-in and FCM. Delivery to real phones can only be checked against the hosted project, since Firebase has no local stand-in for FCM.

## Finished-game records

A finished game is kept as a versioned record (`src/go/finished.ts`) on the phone and in the server's `game_records`. Every later release must be able to read it.

- `format` says how a record is laid out, and `core.rules` which rules version it replays under. `core` holds only what replays and scores the game, and its fields never change meaning. `meta` describes the game and may gain optional fields. `meta.player` is the owner's account id. It is absent for a game played signed out, until history sync claims it, and always there online, with the opponent's.
- Each record has one spelling, so equal records are equal JSON. Times are UTC to the millisecond, as `toISOString` writes them. `startedAt` is the first move and `endedAt` when the result was known, from the phone's clock offline and from the server's event rows online. Setup stones and dead stones are in ascending order. The setup is exactly the handicap stones on their points, with White moving first after them. Ratings are whole numbers, and numbers are spelled as `JSON.stringify` writes them (`7.5`, not `7.50`). An upload is at most 1 MB.
- A reader keeps the fields it doesn't know and writes them back when it rewrites a record, so a newer phone's additions survive an older one.
- An app that meets a newer `format` or `core.rules` keeps the record as it is and lists it as "Saved with a newer version of the app".
- The golden records in `src/go/__tests__/records/` must keep reading and replaying to their stored result. Jest replays them, and the database tests send them to `record_game`. Never edit one once a release wrote that format.
- `valid_game_record` on the server accepts exactly the format-1 records the phone's `readFinished` reads. The server never replays, so it doesn't need the rules. It refuses formats and fields it hasn't learned yet, while the phone reads past them.

Every other game's records (`src/results/finished.ts`, `docs/records.md`) go to the shared schema's `game_records` through `keep_record`. The server checks only what every format has (`format`, `id`, `game`, `endedAt`) and that no seat names another account, and keeps the rest as sent, so a newer app's records need no migration. A record is kept once, never replaced, and only its sender reads it back (`my_records`).

A change to Go's record goes in this order: add golden records for it, teach `readFinished` and `valid_game_record` the same thing in one change, and apply the migration before the app that writes it is released. Never stop accepting what a released app sends.

## How online games stay honest

Go has no hidden information, so both phones check everything.

- **Hash chain.** Each event stores `prev`, the hash of the event before it, and `hash`, which covers `prev`, the event and the whole game state after it. The chain starts from a hash of the game's id, size, komi, rules version and handicap, which the database computes the same way.
- **The phones** parse each event strictly, replay it with the shared rules and compare the hashes. They also compare the stored summary (status, side to move, result, acceptances, chain head) with their own replay. `src/games/go/online/match.ts` holds this logic, and the app, the E2E opponent and the database tests all use it.
- **The database** checks seats, turn order, event numbering, that each event extends the stored chain, each event's shape, that points are on the board, and the phases of the game: scoring starts only after two passes in a row, a resignation names the right winner, and a game ends by score only after both players accept. It can't check captures or the score; the hashes cover those.
- **A disagreement stops the game.** A phone that finds a wrong hash, a malformed event, an illegal move or a summary that differs from its replay calls `dispute_game`. The game becomes `disputed` for both players, the board stays at the last move both agreed on, and an error report records the event and the reason. Network failures never stop a game.
- **Rules version.** Each game records the rules version it started with: 4, the Chinese rules of 2002 with the Chinese handicap. When a rules change would replay a game differently, bump `RULES_VERSION` in `src/go/rules.ts` and `create_game` in a new migration. An older app shows a game of a higher version as needing an update instead of disputing it.

A stopped game usually means a bug or two app versions disagreeing. Read the report, reproduce the game from its stored events with `replay()`, and fix the cause. A stopped game stays stopped, and the players start a new one.

## Testing

You need Node from `.nvmrc`, npm 12.2.0, Java 21, Docker, the Android SDK, the emulator and Maestro (`npm run maestro:install` puts the pinned version in `tools/maestro/`).

```sh
npm run db:start       # the local stack, with every game's schema installed
npm run verify
npm run build:local
adb install -r dist/kiban-local-*.apk
npm run test:offline   # Go's smoke flow and each other game's bot flow
npm run test:online    # Go's flows 06 to 09 and one per other game, against scripted opponents
npm run test:full      # before a release: Go's offline flows 01 to 05 and the other games'
```

`verify` runs the guard, Prettier, ESLint, oxlint, actionlint on the workflows, TypeScript, the unit and screen tests with coverage, and the script tests. It runs the database tests and the hosted install test only when `supabase/`, `src/net/`, a game's `online/` folder or the schema scripts changed since `main`. `verify:all` always runs them, and the `Verify` workflow runs it when started by hand.

`test:offline` runs Go's smoke flow (`e2e/smoke.yaml`) and the other games' bot flows (`e2e/gamebox/01` to `06`) once in airplane mode and turns the network back on afterwards. `test:full` runs Go's offline flows `01` to `05` in place of the smoke flow. Go's flows set Settings' Open at to Go (`e2e/common/open-go.yaml`), so the app opens straight into Go's menu. `test:online` plays Go's flows `06` to `09` and each other game's online flow against API opponents that check every event: creating and joining games, a capture, reopening a game, marking, keep playing, resigning, asking a family member to play, and sending a report; `-- --go` plays only Go's, `-- --others` only the other games'. Screen behaviour is tested in Jest (`src/__tests__/`), so the emulator runs only check what needs a phone. Look at the screenshots under `e2e-output/` before approving a build.

A freshly booted emulator may show a keyboard stylus tutorial that blocks typing. Dismiss it and run `adb shell settings put secure stylus_handwriting_enabled 0`.

## Releasing

Releases are yours to make, from your own computer: `npm run release:play` ([Google Play](#google-play)). Nothing builds or checks a push on its own: run `verify` here, or start the `Verify` workflow by hand (`gh workflow run Verify --repo <owner>/<private-repo>`) when you want CI to check a commit. The only workflow that runs by itself is `Sync reports to issues` ([Reports and issues](#reports-and-issues)).

The version code is the commit count on `main`, so each release can update the one before. Each build writes a JSON manifest next to the APK with the commit, build, version code, schema and SHA-256.

`npm run build:dev` and `npm run build:prod` read `.env.dev.local`, `.env.prod.local` and `.env.signing.kiban.local`, need `APP_VERSION_CODE`, and refuse to build with uncommitted changes. The app's settings (`SUPABASE_*` and `GO_GOOGLE_SERVICES_FILE`, `scripts/lib/app-env.mjs`) come only from that settings file: each one it lacks is passed empty, which the app reads as unset. Otherwise a value in your shell, or in a development `.env`, `.env.local` or `.env.production.local`, which Expo loads for every variable left unset, would end up in the release. When `.env.signing.kiban.local` exists, `npm run build:local` signs with the release key too. A key left in the shell never signs a build, and a prod build without the app's own key stops.

Keep a backup of the signing key and its password: a phone accepts an update only when it is signed with the same key. A phone with a build signed by another key, such as a debug build, must uninstall it first. To roll back, revert on `main` and release again. Never delete family data to roll back code.

### Google Play

The family installs Kiban from Google Play as internal testers. `npm run release:play` builds Kiban from `HEAD` and uploads it with Fastlane Supply (`fastlane/Fastfile`, pinned in `Gemfile.lock`) to the `internal` track, as a completed release. It refuses uncommitted changes and a `HEAD` that isn't on `origin/main`, checks the hosted schema, builds the signed bundle, checks that it is `io.github.jphd3v.kiban` with `HEAD`'s version code, and runs the lane with the key named in `GO_PLAY_SERVICE_ACCOUNT_FILE`. The package and the track are fixed in the Fastfile, and nothing tries another track. The lane refuses a version code that isn't above the newest on the internal track, and Play refuses one it has seen before, so only a commit newer than the last upload can go to Play. It needs `JAVA_HOME` (Java 21) and Ruby 3 first on `PATH`, with `bundle config set --local path vendor/bundle` and `bundle install` done once. If only the upload failed, `npm run release:play -- --upload-only` sends the bundle already built. The lane uploads no release notes; add them in Play Console if you want any. Agents never run it: it signs with your keys.

Set it up once, in this order:

1. **Make its key.** Kiban has its own key: `keytool -genkeypair -v -storetype PKCS12 -keystore ~/.config/kiban/kiban-release.keystore -alias kiban -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Kiban"`. Put its path, password and alias in `KIBAN_KEYSTORE_FILE`, `KIBAN_KEYSTORE_PASSWORD` and `KIBAN_KEY_ALIAS` in `infra.env`, and back it up.
2. **Add it to Firebase.** In the Firebase project, add Android apps `io.github.jphd3v.kiban` and `io.github.jphd3v.kiban.dev`, and `io.github.jphd3v.kiban.local` for the emulator, then download `google-services.json` again to the path in `GO_GOOGLE_SERVICES_FILE`. `npm run infra` refuses a file without the first two; a retired app's entries may stay.
3. **Run `npm run infra`.** It checks the key, writes `.env.signing.kiban.local`, installs the games' schemas and deploys `shoutan-push`.
4. **Create the app** in Play Console with the package `io.github.jphd3v.kiban`, and give Play App Signing the key from step 1: before the first upload, choose to use your own key, export it from the Java keystore with Google's PEPK tool and upload the file it writes. The same key stays the upload key. Google can't reset a key it didn't make, so its backup is the only copy. This choice can't be undone.
5. **Make the first internal release by hand.** Build the bundle with `APP_VERSION_CODE=$(git rev-list --count HEAD) ARCHS=arm64-v8a,armeabi-v7a BUNDLE=true node scripts/build-apk.mjs prod`, upload `dist/kiban-prod-*.aab` under Testing → Internal testing, add the family's Google accounts as testers and roll it out. Play doesn't let the API upload an app that has never had a release.
6. **Create the service account.** In a Google Cloud project, enable the Google Play Android Developer API and create a service account with no roles, only for this, and its JSON key. In Play Console, under Users and permissions, invite its e-mail with no account permissions, and give it this app only, with "Release apps to testing tracks". Don't give it "Release to production" or anything else. Keep the key outside the repository, backed up like the signing key, and put its path in `GO_PLAY_SERVICE_ACCOUNT_FILE` in `infra.env`.

Without branch protection on `main`, the releases rely on only the maintainer having write access.

## Reports and issues

The app saves JavaScript errors and feedback on the phone and sends them to Supabase when it can. The APK holds no GitHub credentials. The queue keeps at most 50 reports, repeated errors are grouped by fingerprint, and each report includes recent moves, online events, the app version and recent actions. Native crashes aren't reported.

`npm run sync-issues` files new reports as GitHub issues in this private repository, labelled `from-app`, `bug`, `crash` or `idea`, and `family` or `dev`. A repeated error becomes a comment on its open issue. The `Sync reports to issues` workflow runs it every six hours. Each filed report is marked `filed`, with the issue's link in its notes. `npm run reports` lists reports by status.

Your own requests are ordinary issues. Close one when the change it asks for is done.

The reports login is in `~/.config/kiban/reports.env`: `GO_REPORTS_DATABASE_URL`, the `shoutan_app_reports` database login. Run locally, the issues are filed with the maintainer's `gh` login; the workflow uses its own credential.

`.husky/pre-push` keeps agents in line where the repository has no branch protection: a push from an agent session may only move `main` forward on `origin` or the private mirrors the hook names. Deleting a branch, rewriting `main` or pushing to another remote is refused (see `AGENTS.md`).

## Publishing the source

This repository is private. It holds the Actions and the issues filed from player reports. The source goes to a separate public repository, the `public` remote, from the local `public` branch. That branch has a history of its own, authored by your public identity: one commit per publish, or with `--each-commit` one per private commit since the last publish, each with its own message and dates.

```sh
git config kiban.publicAuthor "Name <id+username@users.noreply.github.com>"   # once, your public name and GitHub no-reply address
git config kiban.privateTerms "Full Name, employer.example"           # once: text that must never be published
npm run publish:public -- --dry-run   # what would be published, and the checks
npm run publish:public                # commits main's source onto public
npm run publish:public -- --each-commit   # or replays each commit since the last publish (add --dry-run to list them)
git push public public:main           # you push; `public` is the public remote
```

`scripts/publish-public.mjs` leaves out `.github/`, `.claude/`, the release tooling only the private repository runs (`fastlane/`, `Gemfile`, `Gemfile.lock`) and `.husky/pre-push`, which names the private remotes. Releases and Actions secrets aren't part of git, so they never reach the public repository. It refuses to publish when the source holds an environment file, a key or token, a hosted Supabase address, the private repository's name, any of the terms in `kiban.privateTerms`, or an e-mail address other than placeholders and GitHub's no-reply ones. With `--each-commit` it checks every commit's source and message, so something added and removed since the last publish is refused too. The terms live in your local git settings, so they aren't in the source either. Agents may only run the dry run. Publish the commit a family release was built from, so the source of every APK given out is public, as the AGPL requires.

### Reserved animals

Before releasing the animal reservation picker, run `npm run infra` to apply
`20261030160000_reserved_animals.sql`. It keeps existing animals, including duplicates,
and adds atomic animal claims and registration with an animal. The released
`register_player` and `set_my_avatar` calls remain available. A conflicting new choice
is refused; an unchanged animal is accepted. No games or player identities are rewritten.
