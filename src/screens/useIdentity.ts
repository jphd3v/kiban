import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Account, Api } from '../net/api';
import { Family, FamilyProblem, FamilyState } from '../net/family';
import { GameOnline, OnlineGames } from '../net/onlineGames';
import { reporter } from '../report/install';
import { Identity, loadIdentity, saveIdentity } from '../ui/prefs';

/**
 * Who is holding the phone, for every game: their name and animal, and the family they belong to
 * once signed in. There is one identity per phone; signing in links it to an account so the family
 * sees the same name and animal on each of the account's phones.
 */
export function useIdentity({
  account,
  connection,
  online = [],
}: {
  account: Account | null;
  connection: Api | null;
  /** The build's games with online play, by id; the family loads their online games with each refresh. */
  online?: readonly (readonly [string, GameOnline])[];
}) {
  const owner = account?.id;
  const [identity, setIdentityState] = useState<Identity>(loadIdentity);
  const setIdentity = useCallback((i: Identity) => {
    saveIdentity(i);
    setIdentityState(i);
  }, []);
  const family = useMemo(
    () => (connection && owner ? new Family(connection, (e) => reporter.captureError(e, 'error', 'family')) : null),
    [owner, connection],
  );
  // The build's games are fixed, so the list is read once.
  const [games] = useState(online);
  const onlineGames = useMemo(
    () =>
      family && connection
        ? new OnlineGames(
            family,
            games.map(([id, o]) => [id, o.connect(connection), o] as const),
          )
        : null,
    [family, connection, games],
  );
  const [familyState, setFamilyState] = useState<FamilyState | null>(() => family?.state() ?? null);
  useEffect(() => {
    setFamilyState(family?.state() ?? null);
    if (!family) return;
    const stop = family.subscribe(setFamilyState);
    const stopOnline = onlineGames?.start();
    void family.refresh();
    return () => {
      stop();
      stopOnline?.();
    };
  }, [family, onlineGames]);
  const me = familyState?.me ?? null;
  // The family's name and animal are what the other phones show, so they win, unless the family has
  // no animal yet: then this phone's goes up.
  const met = useRef<string | null>(null);
  useEffect(() => {
    if (!family || !me) return;
    if (met.current !== me.id) {
      met.current = me.id;
      if (!me.avatar && identity.avatar) void family.reportAvatar(identity.avatar);
    }
    if (familyState?.problem === 'avatarTaken' && !me.avatar && identity.avatar) {
      setIdentity({ ...identity, name: me.name, avatar: undefined });
      return;
    }
    if (me.name !== identity.name || (!!me.avatar && me.avatar !== identity.avatar)) {
      setIdentity({ ...identity, name: me.name, avatar: me.avatar ?? identity.avatar });
    }
  }, [family, me, identity, setIdentity, familyState?.problem]);

  const [joinProblem, setJoinProblem] = useState<FamilyProblem | null>(null);
  /**
   * Finishes the welcome's identity part. With a family code (once signed in) the player joins the
   * family first, and a refusal keeps them on the welcome with the problem. `beforeEnd` runs once nothing can
   * refuse any more, before the welcome ends.
   */
  const welcome = async (name: string, avatar: string | null, code?: string, beforeEnd?: () => void): Promise<FamilyProblem | null> => {
    if (code && family && !me) {
      if (!(await family.register(name, code, avatar))) return family.state().problem ?? 'failed';
    }
    beforeEnd?.();
    setIdentity({ ...identity, name, ...(avatar ? { avatar } : {}) });
    return null;
  };
  const joinFromProfile = async (code: string): Promise<FamilyProblem | null> => {
    if (!family || !identity.name) return 'failed';
    const joined = await family.register(identity.name, code, identity.avatar ?? null);
    const problem = joined ? null : family.state().problem;
    setJoinProblem(problem);
    return problem;
  };
  const rename = async (name: string): Promise<FamilyProblem | null> => {
    if (family && me && name !== me.name && !(await family.rename(name))) return family.state().problem;
    setIdentity({ ...identity, name });
    return null;
  };
  const changeAvatar = async (avatar: string | null): Promise<FamilyProblem | null> => {
    if (family && me && !(await family.changeAvatar(avatar))) return family.state().problem;
    setIdentity({ ...identity, avatar: avatar ?? undefined });
    return null;
  };
  return { identity, family, familyState, onlineGames, me, joinProblem, welcome, joinFromProfile, rename, changeAvatar };
}

export type IdentityState = ReturnType<typeof useIdentity>;
