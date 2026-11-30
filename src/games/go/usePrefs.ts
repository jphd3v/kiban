import { Level } from '../../go/rating';
import { AppChoices, Choice, useAppChoices, usePref } from '../../ui/usePrefs';
import {
  loadConfirmMoves,
  loadCoordinates,
  loadCountSteps,
  loadLikelyAreas,
  loadScoreEstimate,
  loadShowGroups,
  loadShowLiberties,
  loadShowRanks,
  loadShowTerritory,
  loadStarPoints,
  loadTeaching,
  saveConfirmMoves,
  saveCoordinates,
  saveCountSteps,
  saveLikelyAreas,
  saveScoreEstimate,
  saveShowGroups,
  saveShowLiberties,
  saveShowRanks,
  saveShowTerritory,
  saveStarPoints,
  saveTeaching,
  startChoicesFor,
} from './prefs';

/** The player's choices as the Guide and Options show them. */
export interface Choices extends AppChoices {
  teaching: Choice;
  showLiberties: Choice;
  showGroups: Choice;
  showTerritory: Choice;
  likelyAreas: Choice;
  scoreEstimate: Choice;
  confirmMoves: Choice;
  countSteps: Choice;
  coordinates: Choice;
  starPoints: Choice;
  showRanks: Choice;
}

/** Every choice remembered on the phone that changes how the game looks, sounds or helps. */
export function usePrefs() {
  // Coordinates help on the larger boards and only crowd a 9×9, so each size has its own choice.
  const coordinatesBySize = usePref(loadCoordinates, saveCoordinates);
  const teaching = usePref(loadTeaching, saveTeaching);
  const confirmMoves = usePref(loadConfirmMoves, saveConfirmMoves);
  const countSteps = usePref(loadCountSteps, saveCountSteps);
  const showLiberties = usePref(loadShowLiberties, saveShowLiberties);
  const showGroups = usePref(loadShowGroups, saveShowGroups);
  const starPoints = usePref(loadStarPoints, saveStarPoints);
  const showTerritory = usePref(loadShowTerritory, saveShowTerritory);
  const scoreEstimate = usePref(loadScoreEstimate, saveScoreEstimate);
  const likelyAreas = usePref(loadLikelyAreas, saveLikelyAreas);
  const showRanks = usePref(loadShowRanks, saveShowRanks);
  const app = useAppChoices();
  /** Reads every choice back from the phone, after something else has set them. */
  const reloadAll = () => {
    for (const p of [
      coordinatesBySize,
      teaching,
      confirmMoves,
      countSteps,
      showLiberties,
      showGroups,
      starPoints,
      showTerritory,
      scoreEstimate,
      likelyAreas,
      showRanks,
    ])
      p.reload();
  };

  /** Starts the choices from the level (`startChoicesFor`), once at the end of the welcome; after that the player's own changes are kept. */
  const startFor = (level: Level) => {
    startChoicesFor(level);
    reloadAll();
  };

  /** The choices shown in the Guide and Options, both in the sheets over a game and in the main menu, for a board of `size`. */
  const choicesFor = (size: number): Choices => ({
    coordinates: {
      value: coordinatesBySize.value[size] ?? size > 9,
      set: (on) => coordinatesBySize.set({ ...coordinatesBySize.value, [size]: on }),
    },
    starPoints,
    showRanks,
    showLiberties,
    showGroups,
    showTerritory,
    scoreEstimate,
    likelyAreas,
    teaching,
    confirmMoves,
    countSteps,
    ...app,
  });

  return {
    teaching: teaching.value,
    confirmMoves: confirmMoves.value,
    countSteps: countSteps.value,
    showLiberties: showLiberties.value,
    showGroups: showGroups.value,
    starPoints: starPoints.value,
    showTerritory: showTerritory.value,
    scoreEstimate: scoreEstimate.value,
    likelyAreas: likelyAreas.value,
    showRanks: showRanks.value,
    startFor,
    choicesFor,
  };
}
