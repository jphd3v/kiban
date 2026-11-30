import type { GameOnline } from '../../../net/onlineGames';
import { goApi } from './goApi';
import { loadGo, type GoLoad } from './lobby';

/** Go's online play, for the shell: its games are loaded through Go's schema with each family refresh, and acted on from the shell's pages. */
export const goOnline: GameOnline<GoLoad> = {
  connect(connection) {
    const api = goApi(connection);
    return {
      load: (me) => loadGo(api, me),
      actions: {
        join: (id) => api.joinGame(id),
        cancel: (id) => api.cancelGame(id),
        ask: (seat, invited, options) => {
          const color = seat === 0 ? 'black' : 'white';
          const size = options?.size ?? 9;
          const handicap = options?.handicap ?? 0;
          return invited ? api.askToPlay(invited, size, color, handicap) : api.createGame(size, color, handicap);
        },
        watch: (onChange) => api.watchLobby(onChange, () => {}, 'go-lobby'),
      },
    };
  },
};
