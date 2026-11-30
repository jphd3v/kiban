import { act, renderHook } from '@testing-library/react-native';
import { REPLAY_MS, useLookBack } from '../useLookBack';

type Props = { id: string | null; total: number; replayLast?: boolean };
const look = (initial: Props) => renderHook((p: Props) => useLookBack(p.id, p.total, p.replayLast), { initialProps: initial });

beforeEach(() => {
  localStorage.clear();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

describe('useLookBack', () => {
  it('shows the latest move until the player steps back, and steps to the start and back to the latest', async () => {
    const { result } = await look({ id: 'g1', total: 3 });
    expect(result.current).toMatchObject({ n: null, shown: 3, back: true, forward: false });
    await act(() => result.current.toBack());
    expect(result.current).toMatchObject({ n: 2, shown: 2, forward: true });
    await act(() => result.current.toStart());
    expect(result.current).toMatchObject({ n: 0, shown: 0, back: false, forward: true });
    await act(() => result.current.toForward());
    expect(result.current.n).toBe(1);
    await act(() => result.current.toLatest());
    expect(result.current).toMatchObject({ n: null, shown: 3 });
  });

  it('stepping forward onto the last move is the latest again', async () => {
    const { result } = await look({ id: 'g1', total: 2 });
    await act(() => result.current.toBack());
    await act(() => result.current.toForward());
    expect(result.current.n).toBeNull();
  });

  it('keeps the position looked at when a move arrives, and says one came in', async () => {
    const { result, rerender } = await look({ id: 'g1', total: 3 });
    await act(() => result.current.toBack());
    await rerender({ id: 'g1', total: 4 });
    expect(result.current).toMatchObject({ n: 2, shown: 2, total: 4, arrived: true });
    await act(() => result.current.toLatest());
    expect(result.current).toMatchObject({ n: null, arrived: false });
  });

  it('starts at the latest move in another game', async () => {
    const { result, rerender } = await look({ id: 'g1', total: 3 });
    await act(() => result.current.toBack());
    await rerender({ id: 'g2', total: 5 });
    expect(result.current).toMatchObject({ n: null, shown: 5 });
  });

  it('plays the other player’s last move again once when the game comes on screen, then not again', async () => {
    const { result, unmount } = await look({ id: 'g1', total: 4, replayLast: true });
    expect(result.current).toMatchObject({ n: 3, replaying: true, back: false });
    await act(() => jest.advanceTimersByTime(REPLAY_MS));
    expect(result.current).toMatchObject({ n: null, replaying: false });
    await unmount();
    const again = await look({ id: 'g1', total: 4, replayLast: true });
    expect(again.result.current.n).toBeNull();
  });

  it('shows nothing earlier with no game', async () => {
    const { result } = await look({ id: null, total: 0 });
    expect(result.current).toMatchObject({ n: null, shown: 0, back: false, forward: false });
  });
});
