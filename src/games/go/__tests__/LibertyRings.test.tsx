import { render, screen } from '@testing-library/react-native';
import Svg from 'react-native-svg';
import { LibertyRings } from '../board/LibertyRings';

it.each([9, 13, 19])('on %s-line boards, shared liberties keep both halves and each last-liberty warning', async (n) => {
  const cell = 360 / (n + 1);
  await render(
    <Svg>
      <LibertyRings
        n={n}
        cell={cell}
        origin={cell}
        liberties={[
          { point: 0, black: true, white: false, last: { black: false, white: false } },
          { point: 1, black: false, white: true, last: { black: false, white: true } },
          { point: 2, black: true, white: true, last: { black: true, white: false } },
          { point: 3, black: true, white: true, last: { black: true, white: true } },
        ]}
      />
    </Svg>,
  );
  expect(screen.getByTestId('liberty-0-black').props.r).toBeCloseTo(cell * 0.1275);
  expect(screen.queryByTestId('liberty-0-black-last')).toBeNull();
  expect(screen.getByTestId('liberty-1-white-last')).toBeTruthy();
  expect(screen.getByTestId('liberty-2-black').props.d).not.toBe(screen.getByTestId('liberty-2-white').props.d);
  expect(screen.getByTestId('liberty-2-black-last')).toBeTruthy();
  expect(screen.queryByTestId('liberty-2-white-last')).toBeNull();
  expect(screen.getByTestId('liberty-3-black-last')).toBeTruthy();
  expect(screen.getByTestId('liberty-3-white-last')).toBeTruthy();
});

it('rims each ring in the opposite tone, so it shows on a territory square of its own colour', async () => {
  await render(
    <Svg>
      <LibertyRings
        n={9}
        cell={36}
        origin={36}
        liberties={[
          { point: 0, black: true, white: false, last: { black: false, white: false } },
          { point: 1, black: true, white: true, last: { black: false, white: false } },
        ]}
      />
    </Svg>,
  );
  for (const id of ['liberty-0-black', 'liberty-1-black', 'liberty-1-white']) {
    const ring = screen.getByTestId(id).props;
    const rim = screen.getByTestId(`${id}-rim`).props;
    expect(rim.strokeWidth).toBeGreaterThan(ring.strokeWidth + 1);
    expect(rim.d ?? rim.r).toEqual(ring.d ?? ring.r);
  }
  // Colours arrive processed, as ARGB numbers.
  const light = (id: string) => ((screen.getByTestId(`${id}-rim`).props.stroke.payload >>> 16) & 0xff) > 0x80;
  expect(light('liberty-0-black')).toBe(true);
  expect(light('liberty-1-white')).toBe(false);
});
