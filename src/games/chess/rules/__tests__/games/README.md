# Game records used by `games.test.ts`

Three famous games, written out in standard algebraic notation in `games.ts`. None of them ship in the app.

| Game                                               | Why it is here                                      |
| -------------------------------------------------- | --------------------------------------------------- |
| Anderssen–Kieseritzky, London 1851 (Immortal Game) | Sacrifices, a king move out of check, mate          |
| Morphy–Brunswick and Isouard, Paris 1858 (Opera)   | Castling queenside, a pin, mate on the back rank    |
| Ed. Lasker–Thomas, London 1912                     | Castling kingside, a king hunt, mate by a king move |

The moves of a game are facts, not a work anyone holds copyright in, and these games were played over a
century ago; they are reproduced in countless books and databases. En passant and promotion are tested
with positions in `rules.test.ts`.
