// Player-facing wording for why the family could not do what was asked, in every game.
import { phrase, t } from './i18n';

/** The spoken words for the "your move" count, in every game. */
export const yourMoveText = (n: number) => (n === 1 ? t('1 game waits for your move') : t('{n} games wait for your move', { n }));

/** The spoken words for the count of invitations waiting for an answer, in every game. */
export const invitationsText = (n: number) => (n === 1 ? t('1 invitation to play') : t('{n} invitations to play', { n }));

const familyProblems = {
  wrongFamilyCode: phrase('That family code did not match. Please try again.'),
  avatarTaken: phrase('Someone already has that animal. Please choose another.'),
  nameTaken: phrase('Someone already has that name. Please choose another.'),
  offline: phrase('Could not connect. Check your connection and try again. You can always play offline.'),
  unavailable: phrase('Online play isn’t switched on yet. You can keep playing on this phone.'),
  failed: phrase('Something went wrong. It was reported; please try again.'),
};

/** Why the last action on the family failed. Stays until the next action. */
export type FamilyProblem = keyof typeof familyProblems;

export const familyProblemText = (p: FamilyProblem) => t(familyProblems[p]);
