/** Real games as ICCS moves, with how each ended over the board. See README.md. */
export const GAMES = [
  {
    name: 'Bi Binbin–Wen Jing, Chinese national championship 2000',
    source: 'https://www.xqbase.com/xqbase/?gameid=1',
    ended: 'red wins',
    moves:
      'h2-e2 b9-c7 h0-g2 h7-f7 i0-h0 h9-g7 c3-c4 g6-g5 b2-b4 g9-e7 b0-c2 g7-f5 ' +
      'd0-e1 f9-e8 e2-d2 b7-b5 c0-e2 i9-g9 h0-h4 a6-a5 c2-d4 f5-d4 h4-d4 b5-f5 ' +
      'd2-b2 f7-g7 b4-b3 g9-h9 d4-f4 f5-f9 f4-f8 e6-e5 a0-d0 h9-h6 f8-g8 g7-i7 ' +
      'd0-d8 a9-a8 b3-b8 a8-a7 b8-e8 a7-b7 e8-e5 h6-e6 e3-e4 b7-b2 g8-g7 i7-i8 ' +
      'g7-e7 d9-e8 e7-e8 c7-e8 d8-e8 e9-d9 e8-e6 b2-b0 e1-d0 b0-d0 e0-e1 d0-d3 ' +
      'e6-e8 i8-i7 e8-e6 i7-b7 e5-b5 f9-f3 e4-e5 f3-a3 e5-f5 a5-a4 e6-c6 a3-a2 ' +
      'c6-c9 d9-d8 c9-c8 d8-d9 c8-c7 b7-b6 c7-c6 b6-b7 g2-h0 a4-a3 c6-b6 b7-h7 ' +
      'b6-h6 h7-f7 h6-f6 f7-h7 c4-c5 h7-h4 e2-g4 h4-h1 c5-c6 a2-g2 f6-d6 d3-d6 ' +
      'c6-d6',
  },
  {
    name: 'Jin Bo–Miao Yongpeng, Chinese national championship 2000',
    source: 'https://www.xqbase.com/xqbase/?gameid=100',
    ended: 'black wins',
    moves:
      'c3-c4 h9-g7 g3-g4 b7-c7 g0-e2 b9-a7 b0-c2 h7-i7 a0-b0 i9-h9 i0-i2 i6-i5 ' +
      'h0-f1 a9-b9 b2-b7 g9-e7 c2-d4 h9-h5 d4-c6 a6-a5 c6-a7 c7-a7 b0-b2 i5-i4 ' +
      'b7-g7 b9-b2 h2-b2 a7-g7 i2-h2 h5-b5 i3-i4 b5-b2 h2-h7 g7-g4 h7-i7 g4-d4 ' +
      'i7-g7 g6-g5 g7-g6 d4-d1 f1-g3 e6-e5 f0-e1 b2-b3 g3-h5 b3-e3 h5-i7 e3-f3 ' +
      'g6-d6 d1-d3 e1-f0 f9-e8 d0-e1 e5-e4 i4-i5 d3-b3 c4-c5 b3-b8 c5-c6 e7-g9 ' +
      'i7-g6 b8-b0 c0-a2 f3-a3 a2-c4 a3-a0 c6-c7 c9-e7 c7-c8 a5-a4 c8-d8 a4-b4 ' +
      'i5-h5 g5-g4 g6-h8 g4-f4 h5-h6 b0-f0 e1-d0 f0-f3 h6-h7 a0-a7 d6-b6 e7-c5 ' +
      'b6-h6 a7-d7 d8-c8 e8-f9 d0-e1 d9-e8',
  },
  {
    name: 'Liu Dahua–Xu Tianhong, Guangzhou 1999',
    source: 'https://www.xqbase.com/xqbase/?gameid=500',
    ended: 'draw',
    moves:
      'g0-e2 b9-c7 g3-g4 b7-a7 b0-a2 h7-e7 h0-g2 h9-g7 i0-h0 i9-h9 h2-h6 g7-i8 ' +
      'h6-h5 a9-b9 a0-b0 b9-b5 h5-h8 b5-b8 h8-h5 b8-b5 h5-h8 g6-g5 b2-c2 b5-b0 ' +
      'a2-b0 g5-g4 e2-g4 e7-h7 h8-c8 h7-h1 c3-c4 c9-e7 c8-c6 i8-g7 f0-e1 a7-a3 ' +
      'g2-f4 h9-h5 g4-e2 h5-f5 f4-g2 h1-h3 c2-c1 h3-h9 h0-h6 f5-g5 b0-c2 g5-g2 ' +
      'c2-a3 g2-g5 c6-b6 c7-d5 b6-b9 d9-e8 a3-b5 g5-h5 h6-h5 g7-h5 b5-a7 h9-h8 ' +
      'b9-a9 e8-d7 a7-c8 e9-d9 c1-d1 e6-e5 a9-f9 h5-f6 f9-f7 d9-d8 c8-d6 d5-e3 ' +
      'f7-d7 f6-d7 d6-f7 d7-b6 f7-h8 b6-c4 h8-i6 c4-b2 d1-b1 e3-f5 i3-i4 e5-e4 ' +
      'i6-h8 a6-a5 h8-g6 a5-a4 i4-i5 d8-e8 e1-d2 b2-d3 e0-f0 a4-b4 b1-e1 f5-g3 ' +
      'g6-h4 b4-c4 e1-g1 c4-c3 d2-e1 d3-f4 i5-i6 g3-h1 e2-g4 h1-i3 c0-e2 e4-e3 ' +
      'i6-h6 c3-d3 f0-e0 e3-f3 g1-f1 i3-h5 f1-h1 h5-f6 h1-i1 f6-h5 i1-i8 d3-e3 ' +
      'e2-c4 f4-d3 i8-i1 d3-e5 i1-h1 h5-f4 g4-i2 f3-g3 h4-f5 g3-h3 h1-f1 e8-e9 ' +
      'h6-g6 f4-h5 f5-e3',
  },
  {
    name: 'Jing Xueyi–Cheng Junchao, Chinese national championship 2004, round 9',
    source: 'https://www.xqbase.com/xqbase/?gameid=3000',
    ended: 'red wins',
    moves:
      'h2-d2 b9-c7 h0-g2 b7-a7 b0-a2 a9-b9 a0-b0 h9-i7 f0-e1 i9-h9 c3-c4 h7-g7 ' +
      'g0-e2 c9-e7 b2-c2 a7-a3 b0-b9 c7-b9 g3-g4 b9-d8 i3-i4 a6-a5 i0-f0 h9-h5 ' +
      'd2-d9 e9-d9 f0-f8 g6-g5 g4-g5 h5-g5 g2-f4 a3-a4 a2-b4 g5-b5 f4-d3 b5-h5 ' +
      'c2-d2 d9-e9 f8-d8 f9-e8 d8-b8 e7-c9 b8-b9 g9-e7 d3-b2 i7-g6 b2-a4 a5-a4 ' +
      'b4-c6 h5-d5 d2-b2 g7-g9 e3-e4 d5-d6 c6-a7 e6-e5 c4-c5 e5-e4 c5-c6 d6-d5 ' +
      'a7-c8 e9-f9 b9-b6 d5-c5 c6-c7 c5-c7 b6-f6 g6-f8 e0-f0 c7-c8 f6-f8 f9-e9 ' +
      'b2-b9 c9-a7 b9-g9 e9-d9 g9-i9 c8-c6 f8-e8 a7-c5 e8-i8 c6-h6 f0-e0 a4-b4 ' +
      'i9-i6 b4-b3 i4-i5 b3-c3 i8-f8 h6-d6 i6-f6 e4-f4 i5-i6 c3-c2 f6-h6 f4-e4 ' +
      'f8-f3 c2-c1 f3-i3 c1-d1 h6-h0 e7-g5 e2-g4 e4-f4 g4-i2 d6-e6 i3-d3 d9-e9 ' +
      'd3-d1 e6-i6 d1-d5 c5-e7 d5-f5 f4-e4 f5-e5 e4-d4 h0-h2 i6-i4 h2-e2 i4-e4 ' +
      'e5-d5 e9-f9 d5-f5 f9-e9 e0-f0 e4-e3 f5-f4 d4-d3 i2-g0 g5-i7 f4-d4 d3-c3 ' +
      'e1-d2 i7-g5 e2-e0 g5-i7 d4-f4 i7-g5 f4-f6 g5-i7 d2-e1 e3-g3 e0-e7 g3-g0 ' +
      'f0-f1 g0-g3 e7-e2 c3-d3 e1-d2 i7-g9 e2-e1 e9-e8 c0-e2 g9-e7 f6-f8 e8-e9 ' +
      'f8-f7 e9-d9 e1-d1 g3-e3 d0-e1 d9-e9 d1-d0 e9-e8 e2-c0 e3-h3 d0-e0 e8-d8 ' +
      'f7-e7 h3-f3 e1-f2 d3-d2 e0-d0 d2-c2 e7-e2',
  },
] as const;
