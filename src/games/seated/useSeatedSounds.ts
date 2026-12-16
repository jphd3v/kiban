import { useEffect, useRef, useState } from 'react';
import { Animated } from 'react-native';
import { MAX_TAKE_MS } from '../../ui/useMoveMotion';
import type { SeatedRow } from '../../net/seated';
import type { Match } from '../../net/useMatch';
import { haptic } from '../../ui/haptics';
import { useReduceMotion } from '../../ui/motion';
import { cue } from '../../ui/sound';
import type { LookBack } from '../../ui/useLookBack';
import { useSoundSequence } from '../../ui/useSoundSequence';
import type { SeatedGame, SeatedState } from './types';

/** Follow the live game, not the position being studied. A refresh or replay isn't a move. */
export function useSeatedSounds<C extends string, T, G extends SeatedState<C>, Row extends SeatedRow<C>>(
  def: SeatedGame<C, T, G, Row>,
  key: string | undefined,
  game: G | undefined,
  viewer: C | null,
  match: Match<C, Row, G> | null,
  look: LookBack,
  visible: boolean,
) {
  const still = useReduceMotion();
  const looking = look.n !== null;
  const playSounds = useSoundSequence(looking ? 'history' : key, visible);
  const entry = useRef<{ started?: T } | null>(null);
  const heard = useRef<{ key?: string; game: G } | null>(null);
  const { replaying } = look;
  const reveal = useRef(false);
  const [resultLight] = useState(() => new Animated.Value(1));
  const [tallyLight] = useState(() => new Animated.Value(0));
  useEffect(
    () => () => {
      resultLight.setValue(1);
      tallyLight.setValue(0);
      reveal.current = false;
    },
    [key, visible, still, resultLight, tallyLight],
  );
  useEffect(() => {
    if (!game || (match && match.row.id !== key)) {
      reveal.current = false;
      heard.current = null;
      entry.current = null;
      return;
    }
    const pending = match && game.moves.length > match.row.move_count;
    // Wait for the server before celebrating, and for an unseen move to reach the board.
    if (match && (!visible || (pending && game.result))) return;
    const before = heard.current;
    if (match && replaying) {
      reveal.current = !before || before.key !== key || before.game.moves.length < game.moves.length;
      return;
    }
    heard.current = { key, game };
    const entered = entry.current;
    entry.current = null;
    if (reveal.current && match && !looking) {
      reveal.current = false;
      const last = game.moves.at(-1);
      if (last && last.kind !== 'resign' && last.color !== viewer) {
        const previous = def.rules.replay(game.moves.slice(0, -1) as never[]);
        const landing = def.sounds(previous, game, still).find((c) => ['piece', 'tile', 'stone', 'counter', 'disc'].includes(c.name));
        if (landing) playSounds([landing]);
      }
      return;
    }
    reveal.current = false;
    if (!before || before.key !== key) return;
    if (game.moves.length !== before.game.moves.length) tallyLight.setValue(0);
    if (game.moves.length < before.game.moves.length) {
      playSounds(match ? [] : [cue('undo')]);
      return;
    }
    const last = game.moves.at(-1);
    if (!last || game.moves.length === before.game.moves.length) return;
    const theirs = match && last.color !== viewer;
    // A fast acknowledgement can arrive in the same render as the player's tap.
    if (match && !theirs && !entered && !game.result) return;
    const previous =
      game.moves.length === before.game.moves.length + 1 ? before.game : def.rules.replay(game.moves.slice(0, -1) as never[]);
    const sounds = looking || last.kind === 'resign' ? [] : def.sounds(previous, game, still, theirs ? undefined : entered?.started);
    const tail = sounds.at(-1);
    const take = sounds.findLast((c) => c.name === 'take');
    const arrival = take && !still ? take.delay + MAX_TAKE_MS : 0;
    const flip = sounds.find((c) => c.name === 'flip' || c.name === 'flipPair' || c.name === 'flips');
    const accent = arrival || (flip && !still ? flip.delay + 100 : 0);
    if (accent) {
      Animated.sequence([
        Animated.timing(tallyLight, { toValue: 1, delay: Math.max(0, accent - 90), duration: 90, useNativeDriver: true }),
        Animated.timing(tallyLight, { toValue: 0, duration: 280, useNativeDriver: true }),
      ]).start();
    }
    if (game.result) {
      const win = game.result.winner !== null && (viewer === null || game.result.winner === viewer);
      const ending = Math.max(arrival, tail ? tail.delay + 250 : 0);
      if (ending && !still && visible) {
        resultLight.setValue(0);
        Animated.timing(resultLight, { toValue: 1, delay: Math.max(0, ending - 130), duration: 180, useNativeDriver: true }).start();
      }
      sounds.push(cue(win ? 'win' : 'end', ending));
    } else if (theirs && tail?.name !== 'pass' && tail?.name !== 'check' && tail?.name !== 'crown') {
      sounds.push(cue('turn', tail ? tail.delay + 200 : 0));
    }
    playSounds(sounds);
    if (theirs) void haptic('light');
  }, [key, game, viewer, match, looking, replaying, visible, def, still, playSounds, resultLight, tallyLight]);
  return { playSounds, still, entry, resultLight, tallyLight };
}
