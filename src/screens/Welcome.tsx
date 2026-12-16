import { useRef, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, KeyboardAvoidingView, Modal, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Account } from '../net/api';
import type { FamilyProblem, FamilyState } from '../net/family';
import { AboutLine } from '../ui/AboutLine';
import { Button, IconButton } from '../ui/Buttons';
import { usePending } from '../ui/usePending';
import { LANGUAGES, t } from '../ui/i18n';
import { build } from '../config';
import { colors } from '../ui/theme';
import type { AppChoices } from '../ui/usePrefs';
import { familyProblemText } from '../ui/familyText';
import { AccountPanel } from '../account/AccountPanel';
import { MenuRow } from '../ui/Menu';
import { AvatarChoice, FamilyCodeInput } from '../ui/hub/parts';
import { styles } from '../ui/hub/styles';
import welcomeArt from '../../assets/welcome-cats.png';

/** What each app's mark (BUILDS in app.config.ts) means, shown under it. */
const MOTTO: Record<string, () => string> = {
  手談: () => t('A conversation in stones'),
  棋盤: () => t('One board, many games'),
};

export interface WelcomeProps {
  account: Account | null;
  /** Whether this build has a family server to join. */
  canJoin: boolean;
  /** Whether the signed-in account is in the family. */
  family: { member: true } | { member: false; problem: FamilyProblem | null };
  language: AppChoices['language'];
  /** The family, once there is one; the welcome back waits on it for the player's profile. */
  familyState: FamilyState | null;
  onRefresh: () => Promise<void>;
  /** The player chose to sign in as someone who has played before: every game takes its answer from the account. */
  onReturning: () => void;
  /** The returning player's account has no profile in the family, so they start as new after all. */
  onNoProfile: () => void;
  /**
   * Ends the welcome with the player's name and animal. With a family code, joins the family first; resolves
   * with the problem when the family refused, and the welcome stays.
   */
  onWelcome: (name: string, avatar: string | null, familyCode?: string) => Promise<FamilyProblem | null>;
  /** Android's back steps back through the welcome; the welcome sets what it does. */
  back: { current: () => void };
}

/** The welcome, a page of its own over whatever the shell shows. Android's back steps back through it, and never leaves the app. */
export function WelcomePage(p: Omit<WelcomeProps, 'back'>) {
  const back = useRef<() => void>(() => {});
  return (
    <Modal visible animationType="slide" transparent={false} onRequestClose={() => back.current()}>
      <SafeAreaView style={styles.screen}>
        {/* The welcome has fields low down: the page shrinks above the keyboard so they can scroll into view. */}
        <KeyboardAvoidingView behavior="padding" style={styles.keyboard}>
          <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <Welcome {...p} back={back} />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

/**
 * `choose`: new here, or played before. `about`: name and animal, for a new player.
 * `family`: the optional sign-in and family code that end a new player's welcome.
 * `returning`: sign-in, after which the family's profile comes back and the welcome ends.
 */
type Step = 'choose' | 'about' | 'family' | 'returning';

/**
 * The first start. A new player answers the profile's questions and may then sign in for the family;
 * a returning player signs in and gets their profile back. Without a family server there is nothing to
 * sign in to, so the welcome is only the questions. Nothing is saved until the welcome ends.
 */
export function Welcome(p: WelcomeProps) {
  const first: Step = p.canJoin ? 'choose' : 'about';
  const [step, setStep] = useState<Step>(first);
  const [name, setName] = useState('');
  const [nameProblem, setNameProblem] = useState<FamilyProblem | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [joinProblem, setJoinProblem] = useState<FamilyProblem | null>(null);
  const signedIn = !!p.account;
  const joining = signedIn && !p.family.member;

  const previous: Step | null =
    step === 'family' ? 'about' : step === 'about' && first === 'choose' ? 'choose' : step === 'returning' ? 'choose' : null;
  p.back.current = () => previous && setStep(previous);

  const start = async () => {
    if (busy) return;
    Keyboard.dismiss();
    setBusy(true);
    const problem = await p.onWelcome(name.trim(), avatar, joining ? code.trim() || undefined : undefined);
    setBusy(false);
    if (problem === 'nameTaken' || problem === 'avatarTaken') {
      setNameProblem(problem);
      setStep('about');
    } else setJoinProblem(problem);
  };

  const title = step === 'returning' ? t('Welcome back') : t('Welcome!');
  return (
    <>
      <View style={styles.setupHeader}>
        {previous ? (
          <IconButton label={t('Back')} icon="arrow-back" testID="welcome-back" size={44} onPress={() => setStep(previous)} />
        ) : (
          <View style={styles.stoneIcon}>
            <View style={styles.blackStoneHalf} />
            <View style={styles.whiteStoneHalf} />
          </View>
        )}
        <Text style={styles.appTitle}>{title}</Text>
      </View>

      {step === 'choose' && (
        <>
          <View style={styles.welcomeArt}>
            <Image source={welcomeArt} style={styles.welcomeCats} resizeMode="contain" accessible={false} />
            <Text style={styles.welcomeName} accessibilityRole="header">
              {build.appName}
              {!!build.mark && <Text style={styles.welcomeHanzi}> {build.mark}</Text>}
            </Text>
            {!!MOTTO[build.mark] && <Text style={styles.welcomeMotto}>{MOTTO[build.mark]()}</Text>}
          </View>
          <MenuRow
            primary
            icon="sparkles-outline"
            title={t('I’m new here')}
            detail={t('Choose your name and an animal')}
            testID="welcome-new"
            onPress={() => setStep('about')}
          />
          <MenuRow
            icon="log-in-outline"
            title={t('I have played before')}
            detail={t('Sign in with your email to get your profile back')}
            testID="welcome-returning"
            onPress={() => {
              p.onReturning();
              setStep('returning');
            }}
          />
        </>
      )}

      {step === 'about' && (
        <>
          <Text style={styles.hint}>{t('Enter your name and choose an animal if you like.')}</Text>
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
              testID="welcome-name"
            />
            {nameProblem === 'nameTaken' && (
              <Text style={styles.error} testID="welcome-name-error">
                {familyProblemText(nameProblem)}
              </Text>
            )}
          </View>
          <View style={styles.section}>
            <Text style={styles.label}>{t('Your animal')}</Text>
            <AvatarChoice
              avatar={avatar}
              onChoose={(a) => {
                setAvatar(a);
                setNameProblem(null);
              }}
              testID="welcome-avatar"
            />
            {nameProblem === 'avatarTaken' && (
              <Text style={styles.error} testID="welcome-avatar-error">
                {familyProblemText(nameProblem)}
              </Text>
            )}
            <Text style={styles.hint}>{t('Shown beside your name.')}</Text>
          </View>
          {p.canJoin ? (
            <Button
              label={t('Next')}
              variant="primary"
              testID="welcome-next"
              disabled={!name.trim()}
              onPress={() => {
                Keyboard.dismiss();
                setStep('family');
              }}
            />
          ) : (
            <StartButton busy={busy} disabled={!name.trim()} onPress={() => void start()} />
          )}
        </>
      )}

      {step === 'family' && (
        <>
          {!signedIn && (
            <Button
              label={t('Play on this device')}
              variant="primary"
              testID="welcome-done"
              disabled={busy}
              busy={busy}
              onPress={() => void start()}
            />
          )}
          <Text style={styles.hint}>{t('Online you play others on their own phones. You can also sign in later from your profile.')}</Text>
          <AccountPanel account={p.account} title={t('Play online (optional)')} hint={null} />
          {joining && (
            <View style={styles.section}>
              <Text style={styles.label}>{t('Online play')}</Text>
              <Text style={styles.hint}>{t('Enter the family code once to find each other and play online.')}</Text>
              <FamilyCodeInput
                value={code}
                onChange={(text) => {
                  setCode(text);
                  setJoinProblem(null);
                }}
                testID="welcome-family-code"
              />
              {joinProblem && (
                <Text style={styles.error} testID="welcome-error">
                  {familyProblemText(joinProblem)}
                </Text>
              )}
            </View>
          )}
          {signedIn && <StartButton busy={busy} disabled={false} onPress={() => void start()} />}
        </>
      )}

      {step === 'returning' && (
        <>
          <Text style={styles.hint}>{t('Sign in with the email you used before. Your name, animal and games come back.')}</Text>
          <AccountPanel account={p.account} title={t('Sign in')} hint={null} />
          {signedIn && (
            <Returning
              familyState={p.familyState}
              onRefresh={p.onRefresh}
              onNew={() => {
                p.onNoProfile();
                setStep('about');
              }}
            />
          )}
        </>
      )}

      {/* Wherever the welcome begins, the language can be changed first. */}
      {step === 'choose' || (step === 'about' && first === 'about') ? (
        <View style={[styles.welcomeFooter, step === 'choose' && styles.welcomeFooterBottom]}>
          <LanguageRow language={p.language} />
          <AboutLine testID="welcome-about" />
        </View>
      ) : null}
    </>
  );
}

/** The four languages in one line, so a new player can switch before reading on. */
function LanguageRow({ language }: { language: AppChoices['language'] }) {
  return (
    <View style={styles.languageRow}>
      {LANGUAGES.map((l, i) => (
        <Text key={l.value} style={styles.languageItem}>
          {i > 0 ? ' · ' : ''}
          <Text
            style={l.value === language.value ? styles.languageCurrent : null}
            onPress={() => language.set(l.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: l.value === language.value }}
            testID={`welcome-lang-${l.value}`}
          >
            {l.label}
          </Text>
        </Text>
      ))}
    </View>
  );
}

function StartButton(p: { disabled: boolean; busy: boolean; onPress: () => void }) {
  return (
    <Button label={t('Start playing')} variant="primary" testID="welcome-done" busy={p.busy} disabled={p.disabled} onPress={p.onPress} />
  );
}

/**
 * Signed in on the way back: the family's profile is looked up, and once found the welcome ends on
 * its own (the identity takes the family's name). An account with no profile in the family starts as new.
 */
function Returning(p: { familyState: FamilyState | null; onRefresh: () => Promise<void>; onNew: () => void }) {
  const [retry, retrying] = usePending(p.onRefresh);
  const lobby = p.familyState;
  if (lobby?.me === null)
    return (
      <View style={styles.section} testID="welcome-no-profile">
        <Text style={styles.hint}>{t('This email has no profile yet. Tell the game about yourself, then enter the family code.')}</Text>
        <Button label={t('Next')} variant="primary" testID="welcome-continue" onPress={p.onNew} />
      </View>
    );
  if (lobby && !lobby.online)
    return (
      <View style={styles.section}>
        <Text style={styles.error} testID="welcome-offline">
          {t('Could not connect. Check your connection and try again. You can always play offline.')}
        </Text>
        <Button label={t('Try again')} testID="welcome-retry" busy={retrying} onPress={retry} />
      </View>
    );
  return (
    <View style={styles.waiting} testID="welcome-looking" accessibilityRole="progressbar" accessibilityState={{ busy: true }}>
      <ActivityIndicator size="large" color={colors.accent} />
      <Text style={styles.waitingText}>{t('Looking for your profile…')}</Text>
    </View>
  );
}
