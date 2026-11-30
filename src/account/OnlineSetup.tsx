import { useState } from 'react';
import { build } from '../config';
import { Keyboard, Text, View } from 'react-native';
import type { Account } from '../net/api';
import { Button } from '../ui/Buttons';
import { familyProblemText, type FamilyProblem } from '../ui/familyText';
import { FamilyCodeInput } from '../ui/hub/parts';
import { styles } from '../ui/hub/styles';
import { t } from '../ui/i18n';
import { AccountPanel, Done } from './AccountPanel';

/**
 * Setting up online play, in its two steps: signing in with an email, then joining the family with its code.
 * A step that is done shows a check.
 */
export function OnlineSetup(p: {
  account: Account | null;
  /** Whether the signed-in account is in the family; if not, why the last try to join failed. */
  family: { member: true } | { member: false; problem: FamilyProblem | null };
  onJoin: (familyCode: string) => Promise<FamilyProblem | null>;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [joinProblem, setJoinProblem] = useState<FamilyProblem | null>(null);
  const problem = joinProblem ?? (p.family.member ? null : p.family.problem);
  const join = async () => {
    Keyboard.dismiss();
    setBusy(true);
    setJoinProblem(await p.onJoin(code.trim()));
    setBusy(false);
  };
  return (
    <View style={styles.section} testID="hub-family">
      <Text style={styles.label}>{t('Online')}</Text>
      <Text style={styles.hint}>
        {build.games.length > 1
          ? t(
              'Signing in keeps your name, animal and Go rating in your account, with your online games and your Go games, so they come back on any phone you sign in on. Other games against the bot stay on this phone.',
            )
          : t('Signing in keeps your name, animal, rating and games in your account, so they come back on any phone you sign in on.')}
      </Text>
      <AccountPanel account={p.account} title={null} />
      {p.account &&
        (p.family.member ? (
          <Done testID="hub-family-member" text={t('You’re in the family and can play online with others on their own devices.')} />
        ) : (
          <>
            <Text style={styles.hint}>{t('Enter the family code once to find each other and play online.')}</Text>
            <FamilyCodeInput
              value={code}
              onChange={(text) => {
                setCode(text);
                setJoinProblem(null);
              }}
              testID="hub-family-code"
            />
            {problem && (
              <Text style={styles.error} testID="hub-family-error">
                {familyProblemText(problem)}
              </Text>
            )}
            <Button label={t('Join')} testID="hub-join" busy={busy} disabled={!code.trim()} onPress={() => void join()} />
          </>
        ))}
    </View>
  );
}
