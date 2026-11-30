import { useEffect, useMemo, useState } from 'react';
import type { Family } from '../../../net/family';
import type { OnlineGames } from '../../../net/onlineGames';
import type { GoApi } from './api';
import { goOnline } from './goOnline';
import { Lobby, LobbyState } from './lobby';

/** Go's lobby over the shell's family and online games, with its state; null while there is no family or connection. */
export function useLobby(family: Family | null, online: OnlineGames | null, connection: GoApi | null) {
  const lobby = useMemo(
    () => (family && online && connection ? new Lobby(family, () => online.loadOf(goOnline), connection) : null),
    [family, online, connection],
  );
  const [lobbyState, setLobbyState] = useState<LobbyState | null>(() => lobby?.state() ?? null);
  useEffect(() => {
    setLobbyState(lobby?.state() ?? null);
    if (!lobby) return;
    const stop = lobby.subscribe(setLobbyState);
    const detach = lobby.start();
    void lobby.refresh();
    return () => {
      stop();
      detach();
    };
  }, [lobby]);
  return { lobby, lobbyState };
}
