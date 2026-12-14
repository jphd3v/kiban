import { useEffect, useRef } from 'react';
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
  useEffect(() => {
    if (!game || (match && match.row.id !== key)) {
      heard.current = null;
      entry.current = null;
      return;
    }
    const pending = match && game.moves.length > match.row.move_count;
    // Wait for the server before celebrating, and for an unseen move to reach the board.
    if (match && (!visible || replaying || (pending && game.result))) return;
    const before = heard.current;
    heard.current = { key, game };
    const entered = entry.current;
    entry.current = null;
    if (!before || before.key !== key) return;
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
    if (game.result) {
      const win = game.result.winner !== null && (viewer === null || game.result.winner === viewer);
      sounds.push(cue(win ? 'win' : 'end', tail ? tail.delay + 250 : 0));
    } else if (theirs && tail?.name !== 'pass' && tail?.name !== 'check' && tail?.name !== 'crown') {
      sounds.push(cue('turn', tail ? tail.delay + 200 : 0));
    }
    playSounds(sounds);
    if (theirs) void haptic('light');
  }, [key, game, viewer, match, looking, replaying, visible, def, still, playSounds]);
  return { playSounds, still, entry };
}
