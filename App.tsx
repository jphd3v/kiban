import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/inter';
import { ShipporiMincho_800ExtraBold } from '@expo-google-fonts/shippori-mincho/800ExtraBold';
import Ionicons from '@expo/vector-icons/Ionicons';

import { StatusBar } from 'expo-status-bar';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { build, versionLabel } from './src/config';
import { destinationOf, GAMES, gameEntry, ONLINE_GAMES } from './src/games/registry';
import type { GameId, LaunchDestination } from './src/games/types';
import { api } from './src/net/client';
import { reporter } from './src/report/install';
import { useRecordSync } from './src/account/recordSync';
import { sendReports, useReportSending } from './src/account/reports';
import { canPinShortcuts, pinShortcut, setShortcuts } from './modules/shortcuts';
import { OnlinePage } from './src/screens/OnlinePage';
import { GamesScreen } from './src/screens/GamesScreen';
import { Inbox } from './src/screens/Inbox';
import { useOnlinePlay } from './src/screens/useOnlinePlay';
import { usePresence } from './src/net/usePresence';
import { PushPage } from './src/screens/PushPage';
import { NotificationsSection } from './src/ui/NotificationsSection';
import { OnlineSetup } from './src/account/OnlineSetup';
import { ProfilePage } from './src/account/ProfilePage';
import { StatsPage } from './src/account/StatsPage';
import { useOutsideGame } from './src/screens/outside';
import { startNav, useNavigation } from './src/screens/navigation';
import { usePushAddress, usePushPermission } from './src/account/push';
import { useAccount } from './src/screens/useAccount';
import { WelcomePage } from './src/screens/Welcome';
import { useIdentity } from './src/screens/useIdentity';
import { ErrorBoundary } from './src/ui/ErrorBoundary';
import { FeedbackSheet } from './src/ui/FeedbackSheet';
import { byName, t } from './src/ui/i18n';
import { useReduceMotion } from './src/ui/motion';
import { colors } from './src/ui/theme';
import { GuideSheet, OpenAtSection, Section, SoundRows } from './src/ui/OptionsSheet';
import { loadOpenAt, loadPushAsked, loadPushNote, saveOpenAt, savePushAsked } from './src/ui/prefs';
import { useAppChoices, usePref } from './src/ui/usePrefs';
import { loadSounds } from './src/ui/sound';

loadSounds();

function MenuPage({ children, scrollRef }: { children: ReactNode; scrollRef?: React.RefObject<ScrollView | null> }) {
  const still = useReduceMotion();
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return enter.setValue(1);
    const open = Animated.timing(enter, { toValue: 1, duration: 180, useNativeDriver: true });
    open.start();
    return () => open.stop();
  }, [enter, still]);
  return (
    <SafeAreaView style={[StyleSheet.absoluteFill, styles.profileScreen]}>
      <Animated.ScrollView
        ref={scrollRef}
        style={{ opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }}
        contentContainerStyle={styles.profileScroll}
        persistentScrollbar
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </Animated.ScrollView>
    </SafeAreaView>
  );
}

const shortcut = (g: (typeof GAMES)[number]) => ({ id: g.id, label: t(g.name), icon: g.icon, link: `${build.scheme}://${g.id}` });

export default function App() {
  const onlineScroll = useRef<ScrollView>(null);
  const [loaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
    ShipporiMincho_800ExtraBold,
    ...Ionicons.font,
  });
  const account = useAccount();
  const accountId = account?.id;
  const connection = useMemo(() => (accountId && api ? api.forAccount(accountId) : null), [accountId]);
  const identity = useIdentity({ account: account ?? null, connection, online: ONLINE_GAMES });
  usePushAddress(connection, identity.me?.id);
  useReportSending(identity.me?.id);
  useRecordSync(connection, accountId, identity.me?.id, GAMES);
  // What each game's online games ask of the player, by that game's rules; the family's refreshes bring them.
  // A game whose online games the inbox lists leaves them off its card.
  const onlineCounts = (id: string) => {
    const load = identity.familyState?.me ? identity.onlineGames?.loaded(id) : undefined;
    return load && !load.live ? { yourMove: load.yourMove, yourMoveGame: load.yourMoveGame, invitations: load.invitations } : {};
  };
  const family = identity.family;
  const refreshFamily = useCallback(() => void family?.refresh(), [family]);
  const push = usePushPermission(connection);
  const appChoices = useAppChoices();
  // The launcher's list of games, named in the app's language.
  const language = appChoices.language.value;
  const listed = byName(GAMES);
  useEffect(() => {
    setShortcuts(byName(GAMES).map(shortcut));
  }, [language]);
  // Counts the welcomes that ended: the game then starts afresh, from what the welcome kept.
  const [welcomed, setWelcomed] = useState(0);
  const openAt = usePref(loadOpenAt, saveOpenAt);
  // The app opens at the Games screen unless Open at names one of its games. The splash shows once as the app
  // opens, over the Games screen, not when the welcome comes first nor when Open at goes straight to a game.
  const { nav, go, leaveProfile } = useNavigation(() =>
    startNav<LaunchDestination>(gameEntry(openAt.value)?.id ?? null, !identity.identity.name),
  );
  const { game: openId, launch, profile: profileOpen, stats: statsAt, online: onlineAt, splashOver, sheet } = nav;
  useOutsideGame((g) => {
    const destination = destinationOf(g);
    if (destination) go({ type: 'outside', launch: destination });
  });
  const onLaunched = useCallback(() => go({ type: 'launched' }), [go]);
  const entry = openId === null ? undefined : gameEntry(openId);
  const play = useOnlinePlay({
    identity,
    games: listed.map((g) => ({ id: g.id, name: t(g.name), sides: g.sides, AskOptions: g.AskOptions })),
    onPlaying: () => void push.ask(),
    watching: !!onlineAt || (!entry && !profileOpen),
  });
  usePresence(family, null, !!onlineAt);
  /** An online game opens on its board, from wherever the player is. */
  const openMatch = (game: GameId, id: string) => go({ type: 'open', game, launch: { to: 'match', game, id } });
  const welcoming = !identity.identity.name;
  const opening = loaded && account !== undefined && !splashOver && !welcoming;
  const intro = opening && openId === null && !profileOpen;
  // Notifications are asked about once, as the player joins the family, since invitations may come before
  // their first online game. A player who already turned down Play online's note isn't asked again.
  const [pushAsked, setPushAsked] = useState(() => loadPushAsked() || !loadPushNote());
  const askPush = !!identity.me && !!connection && !welcoming && push.permission === 'off' && !pushAsked && !intro;
  if (!loaded || account === undefined || (openId !== null && !entry)) return <View style={styles.screen} />;
  const onGames = () => go({ type: 'games' });
  const onWelcome = (name: string, avatar: string | null, code?: string) =>
    identity.welcome(name, avatar, code, () => {
      setWelcomed((n) => n + 1);
    });
  // Stats reads the player's results and, once they are in a family, the family's.
  const members = identity.me ? [identity.me.id, ...(identity.familyState?.people.map((x) => x.id) ?? [])] : [];
  const statsSource = { account, connection, me: identity.me?.id ?? null, members };
  const familyOfStats =
    identity.me && connection
      ? {
          me: identity.me.id,
          people: members.map((id) => {
            const x = identity.familyState?.playerOf(id);
            return { id, name: x?.name ?? '', avatar: x?.avatar ?? null, lastSeenAt: x?.last_seen_at, joinedAt: x?.created_at };
          }),
          onPeople: () => go({ type: 'people' }),
          lookup: async (ids: readonly string[]) =>
            (await connection.players(ids)).map((x) => ({
              id: x.id,
              name: x.name,
              avatar: x.avatar,
              lastSeenAt: x.last_seen_at,
              joinedAt: x.created_at,
            })),
        }
      : undefined;
  const openAtSection = (
    <>
      <NotificationsSection push={push} />
      <OpenAtSection
        value={gameEntry(openAt.value) ? openAt.value : 'menu'}
        games={listed}
        onChange={openAt.set}
        onAddShortcut={canPinShortcuts() ? (id) => pinShortcut(shortcut(gameEntry(id)!)) : undefined}
      />
    </>
  );
  const profilePage = (
    <SafeAreaView style={styles.profileScreen}>
      <KeyboardAvoidingView behavior="padding" style={styles.profileKeyboard}>
        <ScrollView contentContainerStyle={styles.profileScroll} keyboardShouldPersistTaps="handled" persistentScrollbar>
          <ProfilePage
            account={account}
            canJoin={!!api}
            profile={identity.identity}
            family={identity.me ? { member: true } : { member: false, problem: identity.joinProblem }}
            takenAvatars={identity.familyState?.takenAvatars}
            busy={identity.familyState?.busy}
            avatarTaken={identity.familyState?.problem === 'avatarTaken'}
            onName={identity.rename}
            onJoin={identity.joinFromProfile}
            onAvatar={identity.changeAvatar}
            onBack={() => go({ type: 'close', page: 'profile' })}
            leave={leaveProfile}
            onStats={() => go({ type: 'stats', game: null })}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <ErrorBoundary onError={(e, stack) => reporter.captureError(e, 'crash', `render${stack.slice(0, 1500)}`)}>
        {entry ? (
          <entry.Screen
            key={welcomed}
            Emblem={entry.Emblem}
            account={account}
            connection={connection}
            identity={identity}
            hasBackend={!!api}
            push={push}
            launch={launch}
            onLaunched={onLaunched}
            covered={welcoming || !!statsAt || !!onlineAt || profileOpen}
            onStats={() => go({ type: 'stats', game: entry.id })}
            onOnline={() => go({ type: 'online', game: entry.id })}
            onProfile={() => go({ type: 'profile' })}
            settings={openAtSection}
            onGames={onGames}
          />
        ) : profileOpen ? (
          profilePage
        ) : (
          <>
            <GamesScreen
              games={listed.map((g) => ({ id: g.id, name: g.name, Emblem: g.Emblem, ...g.summary(account), ...onlineCounts(g.id) }))}
              intro={intro}
              onStats={() => go({ type: 'stats', game: null })}
              onOnline={api ? () => go({ type: 'online', game: null }) : undefined}
              waiting={play?.inbox.length}
              inbox={
                play && (
                  <Inbox
                    play={play}
                    nameOf={(id) => identity.familyState?.nameOf(id)}
                    avatarOf={(id) => identity.familyState?.avatarOf(id) ?? null}
                    now={identity.familyState?.now() ?? Date.now()}
                    onOpen={openMatch}
                  />
                )
              }
              onIntroDone={() => go({ type: 'splashDone' })}
              onRefresh={refreshFamily}
              profile={{ name: identity.identity.name ?? null, avatar: identity.identity.avatar ?? null }}
              onProfile={() => go({ type: 'profile' })}
              onOpen={(id, to) => go({ type: 'open', game: id, launch: to && { ...to, game: id } })}
              onFeedback={() => go({ type: 'sheet', sheet: 'feedback' })}
              onSettings={() => go({ type: 'sheet', sheet: 'settings' })}
            />
            <GuideSheet
              choices={appChoices}
              app={openAtSection}
              visible={sheet === 'settings'}
              onClose={() => go({ type: 'close', page: 'sheet' })}
            >
              <Section icon="volume-medium-outline" title={t('Sound')}>
                <SoundRows choices={appChoices} />
              </Section>
            </GuideSheet>
            <FeedbackSheet
              visible={sheet === 'feedback'}
              about="app"
              allowed={!!identity.me}
              onSignIn={() => go({ type: 'profile' })}
              version={versionLabel}
              onClose={() => go({ type: 'close', page: 'sheet' })}
              onSubmit={(kind, text) => {
                reporter.feedback(kind, text);
                const me = identity.me;
                return me ? sendReports(me.id) : Promise.resolve(false);
              }}
            />
          </>
        )}
        {/* Opened from a game, from the player's own card, the profile lies over the game. */}
        {entry && profileOpen && <View style={StyleSheet.absoluteFill}>{profilePage}</View>}
        {statsAt && (
          <MenuPage>
            <StatsPage
              games={listed.map((g) => ({
                id: g.id,
                name: t(g.name),
                load: () => g.stats?.({ ...statsSource }) ?? Promise.resolve({ games: [] }),
                family: g.family && (() => g.family!(statsSource)),
                ownFit: g.ownFit,
                header: g.StatsHeader && <g.StatsHeader account={account} connection={connection} canJoin={!!api} identity={identity} />,
                list: g.StatsList && (
                  <g.StatsList
                    account={account}
                    connection={connection}
                    canJoin={!!api}
                    identity={identity}
                    // A finished game opens on its board at its result, in place of whatever Stats lay over.
                    onOpen={(id) => go({ type: 'open', game: g.id, launch: { to: 'review', game: g.id, id } })}
                  />
                ),
              }))}
              initial={statsAt.game}
              // Opens in place of whatever Stats lay over: an online game as the server keeps it, any other from its record.
              onOpen={(stat) => {
                const game = stat.game as GameId;
                go({ type: 'open', game, launch: { to: stat.mode === 'online' ? 'match' : 'review', game, id: stat.id } });
              }}
              family={familyOfStats}
              nameOf={(id) => identity.familyState?.nameOf(id)}
              onBack={() => go({ type: 'close', page: 'stats' })}
            />
          </MenuPage>
        )}
        {onlineAt && (
          <MenuPage scrollRef={onlineScroll}>
            <OnlinePage
              scrollRef={onlineScroll}
              play={play}
              picked={onlineAt.game}
              onPick={(game) => go({ type: 'online', game })}
              people={(identity.familyState?.people ?? []).map((x) => ({
                id: x.id,
                name: x.name,
                avatar: x.avatar,
                lastSeenAt: x.last_seen_at,
                joinedAt: x.created_at,
                online: !!identity.familyState?.isOnline(x.id),
              }))}
              nameOf={(id) => identity.familyState?.nameOf(id)}
              now={identity.familyState?.now() ?? Date.now()}
              facts={{
                games: GAMES.flatMap((g) => (g.family ? [{ id: g.id, family: () => g.family!(statsSource) }] : [])),
                gameName: (id) => t(gameEntry(id)?.name ?? id),
              }}
              onOpen={openMatch}
              push={{ permission: push.permission, onTurnOn: () => void push.turnOn() }}
              onBack={() => go({ type: 'close', page: 'online' })}
              setup={
                <OnlineSetup
                  account={account}
                  family={identity.me ? { member: true } : { member: false, problem: identity.joinProblem }}
                  onJoin={identity.joinFromProfile}
                />
              }
            />
          </MenuPage>
        )}
        {askPush && (
          <PushPage
            onAnswer={(turnOn) => {
              savePushAsked();
              setPushAsked(true);
              if (turnOn) void push.ask();
            }}
          />
        )}
        {welcoming && (
          <WelcomePage
            account={account}
            canJoin={!!api}
            family={identity.me ? { member: true } : { member: false, problem: identity.joinProblem }}
            language={appChoices.language}
            familyState={identity.familyState}
            onRefresh={() => identity.family?.refresh() ?? Promise.resolve()}
            onReturning={() => GAMES.forEach((g) => g.onReturning?.(true))}
            onNoProfile={() => GAMES.forEach((g) => g.onReturning?.(false))}
            onWelcome={onWelcome}
          />
        )}
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  profileScreen: { flex: 1, backgroundColor: colors.background },
  profileKeyboard: { flex: 1 },
  profileScroll: { padding: 16, gap: 14, flexGrow: 1 },
});
