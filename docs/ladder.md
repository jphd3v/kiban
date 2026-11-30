# The seated games' bots, measured

How strong each search bot is at each budget, measured by `scripts/ladder.mjs` (not shipped). The bots' behaviour is unchanged; this page is the baseline for levels and for any learned base (#155, #156).

## Method

- Each budget (`BUDGET` in the game's `rules/bot.ts`, the number of positions searched) plays every neighbour up to three steps away, and a random mover, in both colours. A move is a function of the position, the seed and the budget; the seed is `game × 1009 + ply`. Every move goes through the game's own `play`, so every game replays with the rules. A game that reaches 400 plies is a draw.
- A rating per budget is fitted with Bradley-Terry (draws count half) and shown as Elo with a random mover at 0. The range is the 5th to 95th percentile of 100 resamples of the games. 20 games per pair (Reversi 30); ratings within about 50 of each other are not told apart.
- Elo here is a scale between bots. It is not comparable across games, and the top is stretched: a bot beats its slightly weaker self more often than a person would.
- Time per move is Node on an Apple-silicon Mac, with several games playing at once. Hermes has no JIT and is slower by 5 to 20 times: the emulator's own timings are below.
- Chess is also played against Stockfish (`brew install stockfish`)'s `UCI_Elo` (1320 to 3190) at 100 ms a move (`--stockfish`). That scale is calibrated for longer games, so it places the bot, it is not a rating from any server.

```
node --import tsx scripts/ladder.mjs --game <chess|checkers|reversi|mill|xiangqi> [--games 20] [--budgets 80,310,...] [--out file.json]
node --import tsx scripts/ladder.mjs --game chess --stockfish [--games 20] [--levels 1320,1600,...]
```

## Results

Per game: the budget, its Elo (random mover = 0) with the 5th to 95th percentile range, and the mean time per move in Node. The current budget is in bold.

**Chess** (360 games, 23 drawn, 87 plies on average)

| Budget     | Elo  | Range        | ms    |
| ---------- | ---- | ------------ | ----- |
| 50         | 646  | 574 to 687   | 0.2   |
| 190        | 1213 | 1128 to 1287 | 0.6   |
| 750        | 1454 | 1340 to 1548 | 2.2   |
| 3,000      | 1674 | 1558 to 1793 | 8.4   |
| **12,000** | 1809 | 1693 to 1933 | 34    |
| 48,000     | 2158 | 2019 to 2342 | 137.2 |

**Checkers** (360 games, 34 drawn, 95 plies on average)

| Budget     | Elo  | Range        | ms    |
| ---------- | ---- | ------------ | ----- |
| 80         | 739  | 678 to 789   | 0.5   |
| 310        | 894  | 820 to 971   | 1.9   |
| 1,250      | 984  | 919 to 1094  | 8.7   |
| 5,000      | 1195 | 1119 to 1293 | 33.4  |
| **20,000** | 1393 | 1309 to 1520 | 161.1 |
| 80,000     | 1470 | 1374 to 1664 | 538   |

**Reversi** (1020 games, 13 drawn, 59 plies on average)

| Budget     | Elo  | Range        | ms   |
| ---------- | ---- | ------------ | ---- |
| 90         | 866  | 814 to 911   | 0.2  |
| 190        | 940  | 890 to 995   | 0.4  |
| 380        | 1053 | 1007 to 1124 | 0.7  |
| 750        | 1160 | 1114 to 1216 | 1.2  |
| 1,500      | 1246 | 1183 to 1337 | 2.6  |
| 3,000      | 1370 | 1303 to 1458 | 4.7  |
| 6,000      | 1415 | 1345 to 1515 | 9.4  |
| **12,000** | 1500 | 1442 to 1603 | 18.5 |
| 24,000     | 1574 | 1495 to 1690 | 37.1 |
| 48,000     | 1664 | 1567 to 1780 | 74.6 |

**Mill** (360 games, 21 drawn, 39 plies on average)

| Budget     | Elo  | Range        | ms  |
| ---------- | ---- | ------------ | --- |
| 120        | 743  | 691 to 796   | 0.8 |
| 470        | 891  | 830 to 964   | 2.7 |
| 1,880      | 1069 | 996 to 1155  | 5   |
| 7,500      | 1194 | 1117 to 1292 | 5.4 |
| **30,000** | 1195 | 1124 to 1290 | 6.2 |
| 120,000    | 1204 | 1129 to 1310 | 6.2 |

**Xiangqi** (360 games, 15 drawn, 78 plies on average)

| Budget     | Elo  | Range        | ms    |
| ---------- | ---- | ------------ | ----- |
| 90         | 678  | 622 to 734   | 0.3   |
| 380        | 985  | 889 to 1095  | 1.4   |
| 1,500      | 1184 | 1054 to 1314 | 4.7   |
| 6,000      | 1374 | 1259 to 1527 | 17.3  |
| **24,000** | 1516 | 1381 to 1696 | 79.4  |
| 96,000     | 1595 | 1467 to 1786 | 307.5 |

Chess against Stockfish `UCI_Elo`, score of the bot (20 games a level) and the Elo it places the bot at:

| Budget    | 1320 | 1600 | 1900 | 2200 | 2500 | Elo        |
| --------- | ---- | ---- | ---- | ---- | ---- | ---------- |
| 50        | 0.02 | 0.02 | 0.03 | 0.02 | 0.02 | below 1320 |
| 190       | 0.25 | 0.15 | 0.02 | 0.02 | 0.02 | about 1250 |
| 750       | 0.60 | 0.30 | 0.10 | 0.02 | 0.02 | about 1450 |
| 3000      | 0.75 | 0.33 | 0.10 | 0.02 | 0.02 | about 1500 |
| **12000** | 0.95 | 0.65 | 0.17 | 0.05 | 0.13 | about 1780 |
| 48000     | 0.90 | 0.60 | 0.45 | 0.15 | 0.13 | about 1840 |

## On the emulator

Mean and 90th-percentile time per move in Hermes (a release build on the Android emulator, 24 moves of a game each, so the figures follow the moves each game happens to reach), at the proposed levels:

| Game     | Budget: mean (p90)                                                                        |
| -------- | ----------------------------------------------------------------------------------------- |
| Chess    | 190: 11 ms (16), 750: 44 (57), 3000: 265 (437), **12000: 723 (978)**, 48000: 3331 (4386)  |
| Checkers | 310: 20 (35), 1250: 81 (145), 5000: 406 (719), **20000: 1439 (2877)**, 40000: 2050 (4266) |
| Reversi  | 380: 10 (14), 1500: 69 (97), 6000: 380 (571), **12000: 210 (380)**, 48000: 634 (668)      |
| Mill     | 470: 8 (11), 1880: 18 (36), 7500: 21 (39), **30000: 18 (38)**                             |
| Xiangqi  | 380: 8 (9), 1500: 43 (88), 6000: 108 (117), **24000: 495 (561)**                          |

Chess runs about 20 times slower than in Node, Checkers 9 times, Reversi 11 and Xiangqi 7 (at the current budgets), Mill only 3 (its searches are short). A budget that is quick in Node can take seconds on a phone, and a phone may be slower than the emulator. Time per move also depends on where a game's moves go, so a single row can be out of order (Reversi's 6000 took longer than its 12000 because the two games differed).

## What it says, per game

- **Chess.** The current bot is about 1800 on Stockfish's scale: well above a casual player, and no beginner's opponent. Each fourfold budget adds 100 to 250 Elo in self-play and about 50 to 300 against Stockfish. The weak end is not measurable against Stockfish (its floor is 1320); the 50-node setting is already hopeless against it.
- **Checkers.** Steady, flattening above the current budget (+77 for four times the cost). The 80,000 setting takes 0.5 s in Node, about 5 s on a phone.
- **Reversi.** The cleanest curve, about 85 Elo for each doubling, through the whole range.
- **Mill.** Stops improving at about 7,500: the 30,000 and 120,000 settings play like it, because the depth cap (`DEPTH`) ends the search first. The current budget spends four times the time for nothing.
- **Xiangqi.** A clean curve, about 80 Elo per doubling of budget, from 678 at 90 to 1595 at 96,000; the current 24,000 is 1516. It plays a real game, not a random one. (The first run of this page read Xiangqi as flat, because the script gave both sides the same budget: Xiangqi's first colour is Red, not White. Fixed, and the run redone.)
- **Gomoku.** A one-move pattern score with no budget, so there is nothing to scale; it has no levels. It now also counts fours and threes made together (a four with an open three, two fours, two open threes) and weighs the best attack the other player would have after each of its eight best points; it was played against the bot it replaces (200 games, alternating colours): 46 wins to 19, the rest drawn on a full board.

Even the smallest budgets beat a random mover by hundreds of Elo (Reversi's 90 nodes: 866). Budget alone cannot make a bot a beginner would beat; the bottom of a scale needs deliberate mistakes (a move drawn among the best few, seeded), which this page did not measure.

## Levels

The levels are in each game's `rules/levels.ts` (`LEVELS`: the budget and the rating of each, `DEFAULT_LEVEL`), and the bot's move at a level is `botTurnAt` (`botMoveAt` in Reversi), a function of the position, the seed and the level. Level 4 (Mill: 3) is the bot as it was, which a game saved before levels keeps, so nobody's game gets weaker; setup opens on level 1; Mill's levels end at 7,500 because a larger budget plays no better there. Ratings are the ladder's Elo, with a random mover at 0, and compare the levels of one game only.

| Game     | 1   | 2    | 3                    | 4         | 5     |
| -------- | --- | ---- | -------------------- | --------- | ----- |
| Chess    | 190 | 750  | 3000                 | **12000** | 24000 |
| Checkers | 310 | 1250 | 5000                 | **20000** | 40000 |
| Reversi  | 380 | 1500 | 6000                 | **12000** | 48000 |
| Mill     | 470 | 1880 | **7500** (30000 was) |           |       |
| Xiangqi  | 380 | 1500 | 6000                 | **24000** | 96000 |

Chess and Checkers stop at 24,000 and 40,000 so the slowest search stays under about 2 s on the emulator (the bot thinks on the screen's thread). A second run measured them against the levels below: Chess 24,000 about 200 Elo above 12,000 (rated about 2010), Checkers 40,000 about 110 above 20,000 (about 1500); Checkers 80,000 was no stronger than 40,000 in that run. Xiangqi's top level, 96,000, takes about 2 s on the emulator and was measured (1595). Gomoku has no levels. The own bot has none either: its `value` feature reads each game's evaluation, never a level's search, so it does not move with the level chosen.

Even level 1 is hundreds of Elo above a random mover, so the gentlest level is not a beginner's opponent. A level below it, with deliberate mistakes (a seeded choice among the best few moves), should be measured with the same script before it is offered.

## Open

- Mill: a deeper `DEPTH` is what would make levels above 7,500 mean something.
