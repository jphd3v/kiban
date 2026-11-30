# Kiban

Kiban (棋盤, "game board") is two-player board games for Android, made for first-time players as much as for experienced ones. In every game you can play a computer opponent, play face to face on one phone, or play online, each on your own phone.

| Game                    | In a line                                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Go** (see below)      | 9×9, 13×13 and 19×19 under the Chinese rules, with handicap, a KataGo bot, the Coach and a rating.         |
| Gomoku                  | Five in a row on a 15×15 board.                                                                            |
| Nine Men's Morris       | Place, slide and fly nine pieces; every mill takes one of the other side's.                                |
| Chess                   | The full rules, with castling, en passant and promotion.                                                   |
| Chinese chess (xiangqi) | Pictures on the pieces by default, so no Chinese is needed; the traditional characters are a setting away. |
| Checkers                | English draughts, with compulsory jumps.                                                                   |
| Reversi                 | The World Othello Federation's rules; the app passes for a player who has no move.                         |

Each game has its rules, a bot, a face-to-face mode with the screen laid out for two people sitting opposite each other, and online play where both phones check every move. Each can also learn to play like you: an optional bot of your own, taught on your phone from your games against the bot, which never leaves it. The Games screen is where the app opens, with one card per game; Stats shows your results and the family's.

Go is the game Kiban goes deepest into, and the screenshots below are Go's.

| Welcome                                                                                                                                       | Games                                                                                                      | Go                                                                                                           | Choosing a bot                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="screenshots/welcome.png" width="150" alt="The first screen: two choices, the cats at their Go table, Kiban 棋盤 and the languages"> | <img src="screenshots/games.png" width="150" alt="The Games screen: one card for each of the seven games"> | <img src="screenshots/menu.png" width="150" alt="Go's menu: play the bot, play on this device, play online"> | <img src="screenshots/bot-setup.png" width="150" alt="Setting up a game against the bot: a beginner game, KataGo or a bot that plays like you, and its level"> |

| The Coach                                                                                                                                    | Face to face¹                                                                                                                                                                            | Online²                                                                                                                                                                                          | Marking dead stones³                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="screenshots/vs-bot-coach.png" width="150" alt="A beginner game against the bot: the Coach's ghost stone, what the last move cost"> | <img src="screenshots/face-to-face.png" width="150" alt="Face to face on 19×19: the final position of Honinbo Shusaku against Honinbo Shuwa, 1846, White's side upside down at the top"> | <img src="screenshots/online-game.png" width="150" alt="An online game between Jane Doe and John Doe, each on their own phone, in the opening of GNU Go against GoKing, 2006 Computer Olympiad"> | <img src="screenshots/marking.png" width="150" alt="After two passes in GNU Go against CrazyStone, 2006 Computer Olympiad: two dead Black stones marked as taken off"> |

| Counting³                                                                                                    | Result³                                                                                                        | Cover                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="screenshots/counting.png" width="150" alt="The count adding up stones and territory step by step"> | <img src="screenshots/result.png" width="150" alt="The result: White wins by 2½ points, with the score table"> | <img src="screenshots/cover.png" width="150" alt="The cover: game 4 of Lee Sedol against AlphaGo on the wall, above two cats playing Go"> |

<sub>¹ Honinbo Shusaku against Honinbo Shuwa, 1846.<br>² The opening of GNU Go against GoKing, 2006 Computer Olympiad.<br>³ GNU Go against CrazyStone, 2006 Computer Olympiad.</sub>

## What's in it

- Seven games on one Games screen, each with its rules, a computer opponent, face-to-face play and online play.
- Online games, each player on their own phone. Players find each other with a shared family code, and both phones check every move.
- A bot of your own in every game: it learns from your moves against the bot on the phone, and you choose how varied or steady it plays.
- Stats with your results in every game, and the family's.
- English, Finnish, Spanish and Italian.

Everything except online play works without a connection. [docs/playing.md](docs/playing.md) goes through the app screen by screen.

### Go

- Boards of 9×9, 13×13 and 19×19, under the Chinese rules of 2002, with handicap stones.
- A computer opponent with seven levels. It runs [KataGo](https://github.com/lightvector/KataGo)'s neural networks on the phone itself, and on phones with 6 GB of memory or more it can play like a human of a chosen rank.
- The Coach for new players: suggested moves, liberties, groups, territory and a running score estimate. The level you give when you start decides which of these are switched on.
- A count that adds up the score one step at a time, so you can see where the points come from.
- A rating for each player, and a handicap that fits two players' ratings.

Go is played under the [Chinese rules of 2002](https://weiqi.org.sg/wp-content/uploads/2025/09/The-Chinese-Rules-of-Weiqi.pdf) (English translation by Guo Juan 5p): area scoring, 7½ points of komi, and no move may repeat an earlier position. Handicap games follow the Chinese custom. [docs/rules.md](docs/rules.md) lists each rule with its article, and every rule has a test that quotes it. The other games' rules are in [docs/playing.md](docs/playing.md).

## Status

This is an early version. Expect rough edges.

- It runs on Android only. The bot's network runs in a native Android module, so an iPhone version would need that ported first.
- Most of the code was written with AI coding agents, then reviewed and tested by the author. It is not production software, and it comes without warranty.
- Online play needs your own Supabase project. This repository holds the database schema and the script that sets a project up, but no server address or keys.
- Go's bot levels' ranks are estimates from games between the levels, not from games against people.
- The Finnish, Spanish and Italian texts haven't been reviewed by native speakers.

## Running it

You need Node 24 (see `.nvmrc`), JDK 21, the Android SDK and an emulator or a phone. The database tests also need Docker.

```sh
nvm use
npm ci
npx jest                   # the rules and the screens, about 20 seconds
npm run build:local        # builds dist/kiban-local-<version>.apk
adb install -r dist/kiban-local-*.apk
```

Without a server the app plays offline. For online play on your machine, start the local database with `npm run db:start` before building. `npm run verify` runs every check, and `npm run test:offline` runs the main device flows on the emulator with [Maestro](https://maestro.mobile.dev).

## Documentation

- [docs/playing.md](docs/playing.md): how the app works, for players, with a section for each game.
- [docs/rules.md](docs/rules.md): Go's rules, article by article.
- [docs/bot.md](docs/bot.md): how Go's computer opponent plays and how its levels were measured.
- [docs/architecture.md](docs/architecture.md) and [docs/glossary.md](docs/glossary.md): how the code is organised, and the names it uses. [docs/games.md](docs/games.md): how a game plugs into the shell.
- [docs/development.md](docs/development.md): conventions for the bot, wording, languages, touch and the checks.
- [docs/releasing.md](docs/releasing.md): hosting, signing, releases and how online games stay honest.
- [AGENTS.md](AGENTS.md): working notes for coding agents, useful for people too.

## License and credits

Kiban is free software under the GNU Affero General Public License, version 3 only. See [LICENSE](LICENSE). Copyright 2026 JPH.

Additional permission under GNU AGPL version 3 section 7: if you modify this program, or any covered work, by linking or combining it with Google Play services or the Firebase libraries for Android (or a modified version of those libraries), containing parts covered by the terms of their licences, the licensors of this program grant you additional permission to convey the resulting work. The app links them only to receive push notifications.

- Go's bot uses KataGo's networks `kata1-b10c128` and `b18c384nbt-humanv0` by David J Wu ("lightvector"), under the KataGo licences, which are MIT-style. [modules/go-net](modules/go-net/README.md) says where they come from and how they were converted.
- The fonts are Inter and Shippori Mincho, under the SIL Open Font License 1.1.
- The cover picture was made by JPH with Google Gemini and ChatGPT. It is shared under the same licence as the app.
- The real games used in the tests come from GNU Go and other sources, listed with their licences in [src/go/\_\_tests\_\_/games/README.md](src/go/__tests__/games/README.md).
- The app's Licences page lists every library it ships, with its licence text.
