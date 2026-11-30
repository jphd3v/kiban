# Game records used by `games.test.ts`

Five games between Chinook and Marion Tinsley from the Man vs. Machine World Checkers Championships,
written out in standard notation in `games.ts` as the University of Alberta's Chinook site lists them
(`games.cs.ualberta.ca/matches/`). None of them ship in the app. The records call the side that moves
first Red; today's rules call it Black. A multi-jump is written by where it starts and ends, and the
test finds the one legal turn that fits.

| Game                                  | Why it is here                                                     |
| ------------------------------------- | ------------------------------------------------------------------ |
| Chinook–Tinsley, London 1992, game 5  | Kings shuffling: a position comes a third time, which ends it here |
| Chinook–Tinsley, London 1992, game 8  | Black wins; double jumps and a man crowned                         |
| Tinsley–Chinook, London 1992, game 14 | White wins; four kings made, kings capturing                       |
| Chinook–Tinsley, London 1992, game 25 | White wins; exchanges and a man crowned with a capture             |
| Tinsley–Chinook, Boston 1994, game 2  | A long draw with kings on both sides; a double jump that crowns    |

Each ended by resignation or agreement, so the test checks that every move is legal and that the
rules see no end of their own, except in game 5. There the players repeated a position a third time
and played on, as tournament rules allow until a draw is claimed; these rules end the game at that
move, and the test checks that. The moves of a game are facts, not a work anyone holds copyright in.
