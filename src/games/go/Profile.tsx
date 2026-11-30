import { rankName } from '../../go/rating';
import { listed } from './history';
import { loadFinished, loadGoProfile, loadHistoryHolder } from './prefs';
import { GoHistory, GoProfileSection } from './ProfileSection';
import type { GameProfileProps } from '../types';

/** The top of Go's Stats while its screen is not mounted: the level and rank, as the phone keeps them. */
export function GoStatsHeader() {
  const profile = loadGoProfile();
  return <GoProfileSection level={profile.level} rank={rankName(profile.rating)} />;
}

/** Go's finished games in Stats while its screen is not mounted. */
export function GoStatsList(p: GameProfileProps & { onOpen: (id: string) => void }) {
  return (
    <GoHistory
      kept={listed(loadFinished(), loadHistoryHolder())}
      nameOf={(id) => p.identity.familyState?.nameOf(id)}
      onOpenGame={p.onOpen}
      inFamily={!!p.account && !!p.identity.me}
      canJoin={p.canJoin}
    />
  );
}
