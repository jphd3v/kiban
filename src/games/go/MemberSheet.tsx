import { handicapFor, rankName } from '../../go/rating';
import type { GoPlayer } from './online/api';
import { levelText } from './copy';
import { t } from '../../ui/i18n';
import { Sheet } from '../../ui/Sheet';
import { TextLink } from '../../ui/Menu';
import { seenText, suggestedStartText } from './onlineText';
import { Fact, ProfileHeader, StatTiles } from './ProfileCard';

/** A player's identity and rating, opened over the game from their picture. */
export function MemberSheet(p: {
  visible: boolean;
  onClose: () => void;
  player: Pick<GoPlayer, 'name' | 'avatar' | 'level' | 'rating' | 'rated_games' | 'last_seen_at'> | undefined;
  online: boolean | undefined;
  /** The server's time as this phone knows it, for how long ago they were seen. */
  now: number;
  myRating?: number;
  onProfile?: () => void;
}) {
  const player = p.player;
  const rating = player?.rating ?? null;
  return (
    <Sheet visible={p.visible} onClose={p.onClose} testID="member-sheet">
      <ProfileHeader
        avatar={player?.avatar ?? null}
        name={player?.name ?? t('Player')}
        subtitle={
          p.online === undefined
            ? t('On this phone')
            : p.online || player?.last_seen_at
              ? seenText(p.online, player?.last_seen_at, p.now)
              : t('Not online right now')
        }
        online={p.online}
      />
      {player && (
        <>
          <StatTiles
            tiles={[
              { value: rating === null ? '?' : rankName(rating), label: t('Rank') },
              { value: rating === null ? '?' : String(Math.round(rating)), label: t('Rating') },
              { value: String(player.rated_games), label: t('Rated games') },
            ]}
          />
          <Fact label={t('Level')} value={player.level ? levelText(player.level) : t('Not chosen yet')} />
          {p.myRating !== undefined && (
            <Fact
              label={t('Suggested handicap on 19×19')}
              value={rating === null ? t('No rating yet') : suggestedStartText(handicapFor(p.myRating, rating, 19), player.name)}
            />
          )}
        </>
      )}
      {p.onProfile && (
        <TextLink label={t('Change your name and animal')} icon="person-outline" testID="member-edit-profile" onPress={p.onProfile} />
      )}
    </Sheet>
  );
}
