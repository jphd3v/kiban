import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button, IconButton } from '../ui/Buttons';
import { t } from '../ui/i18n';
import { colors } from '../ui/theme';
import { familyProblemText, type FamilyProblem } from '../ui/familyText';
import { OnlineSetup } from './OnlineSetup';
import type { Account } from '../net/api';
import { styles } from '../ui/hub/styles';
import { AvatarChoice } from '../ui/hub/parts';
import { MenuRow } from '../ui/Menu';

export interface ProfilePageProps {
  account: Account | null;
  /** Whether this build has a family server to join. */
  canJoin: boolean;
  profile: { name?: string | null; avatar?: string | null };
  /** Whether the signed-in account is in the family; if not, why the last try to join failed. */
  family: { member: true } | { member: false; problem: FamilyProblem | null };
  /** The avatars other members have, and whether the family is busy or refused this phone's avatar. */
  takenAvatars?: readonly string[];
  busy?: boolean;
  avatarTaken?: boolean;
  /** Keeps the family fresh while the page is on screen; returns the stop. */
  watch?: () => () => void;
  /** Renames the player; resolves with the problem when the family's server refused the name. */
  onName: (name: string) => Promise<FamilyProblem | null>;
  onJoin: (familyCode: string) => Promise<FamilyProblem | null>;
  /** Picks the player's avatar, or clears it with null. */
  onAvatar: (avatar: string | null) => Promise<FamilyProblem | null>;
  /** Opens the player's results; without it the page has no Stats row. */
  onStats?: () => void;
  onBack: () => void;
  /** Set to the page's way out, so the back arrow and Android's back both save the name first. */
  leave: { current: () => void };
}

/** The player's profile: name, animal, email sign-in and the family. */
export function ProfilePage(p: ProfilePageProps) {
  // Once given, the name can be changed but never emptied: an empty name would ask for the welcome again.
  const watch = p.watch;
  useEffect(() => watch?.(), [watch]);
  const [avatarProblem, setAvatarProblem] = useState<FamilyProblem | null>(null);
  const [name, setName] = useState(p.profile.name ?? '');
  const [nameProblem, setNameProblem] = useState<FamilyProblem | null>(null);

  const done = async () => {
    const wanted = name.trim();
    if (wanted && wanted !== p.profile.name) {
      const refused = await p.onName(wanted);
      setNameProblem(refused);
      if (refused) return;
    }
    p.onBack();
  };
  p.leave.current = () => void done();

  return (
    <>
      <View style={styles.setupHeader}>
        <IconButton label={t('Back')} icon="arrow-back" testID="hub-back" size={44} onPress={() => void done()} />
        <Text style={styles.setupTitle}>{t('Profile')}</Text>
      </View>
      <View style={styles.section}>
        <Text style={styles.label}>{t('Your name')}</Text>
        <TextInput
          style={styles.nameInput}
          value={name}
          onChangeText={(text) => {
            setName(text);
            setNameProblem(null);
          }}
          placeholder={t('Your name')}
          placeholderTextColor={colors.textMuted}
          maxLength={24}
          accessibilityLabel={t('Player name')}
          testID="hub-player-name"
        />
        {nameProblem && (
          <Text style={styles.error} testID="hub-name-error">
            {familyProblemText(nameProblem)}
          </Text>
        )}
      </View>
      <View style={styles.section}>
        <Text style={styles.label}>{t('Your animal')}</Text>
        <AvatarChoice
          avatar={p.profile.avatar ?? null}
          taken={p.takenAvatars}
          disabled={p.busy}
          onChoose={(a) => void p.onAvatar(a).then(setAvatarProblem)}
          testID="hub-avatar"
        />
        {(avatarProblem || p.avatarTaken) && (
          <Text style={styles.error} testID="hub-avatar-error">
            {familyProblemText(avatarProblem ?? 'avatarTaken')}
          </Text>
        )}
        <Text style={styles.hint}>{t('Shown beside your name.')}</Text>
      </View>
      {p.canJoin && <OnlineSetup account={p.account} family={p.family} onJoin={p.onJoin} />}
      {p.onStats && (
        <MenuRow
          icon="stats-chart-outline"
          title={t('Stats')}
          detail={t('Your results and finished games')}
          testID="hub-stats"
          onPress={p.onStats}
        />
      )}
      <Button label={t('Done')} variant="primary" testID="hub-profile-done" onPress={() => void done()} />
    </>
  );
}
