# Game records used by `games.test.ts`

Four games from Chinese national events, written out as ICCS coordinates in `games.ts`, as the
xqbase.com archive (象棋巫师棋谱仓库) lists them. None of them ship in the app.

| Game                                                 | Why it is here                                         |
| ---------------------------------------------------- | ------------------------------------------------------ |
| Bi Binbin–Wen Jing, national championship 2000       | A central cannon opening, exchanges, a general walking |
| Jin Bo–Miao Yongpeng, national championship 2000     | Black wins; soldiers cross the river and go sideways   |
| Liu Dahua–Xu Tianhong, Guangzhou 1999                | A long draw: horses and cannons in an endgame          |
| Jing Xueyi–Cheng Junchao, national championship 2004 | 175 moves, with checks and evasions in the endgame     |

Each ended by resignation or agreement, so the test checks that every move is legal and that the
rules see no end of their own. The moves of a game are facts, not a work anyone holds copyright in.
