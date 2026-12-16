import Ionicons from '@expo/vector-icons/Ionicons';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MemberFacts, onlineText, type FamilyPerson } from '../account/FamilyStats';
import type { AskOptions, LiveGame } from '../net/onlineGames';
import { ratedGames, type FamilyGame, type FamilyLoad, type RatedGames } from '../results/family';
import { Button, IconButton } from '../ui/Buttons';
import { PushNote, type PushNoteControl } from '../ui/PushNote';
import { styles as hub } from '../ui/hub/styles';
import { t } from '../ui/i18n';
import { useReduceMotion } from '../ui/motion';
import { Sheet } from '../ui/Sheet';
import { colors, fonts, radius } from '../ui/theme';
import { GameRow } from './Inbox';
import { waitedText } from './onlineText';
import { otherOf, type ListedGame, type OnlinePlay } from './useOnlinePlay';

/** The family's finished online games of each game, for what Family tells about a person. */
export interface FactsSource {
  games: readonly { id: string; family: () => Promise<FamilyLoad> }[];
  gameName: (id: string) => string;
}

/**
 * The family's people, each with the online games the player has going with them, and asking someone to play:
 * the person first, then the game and the side. `picked` shows one game's games alone.
 */
export function OnlinePage(p: {
  scrollRef: React.RefObject<ScrollView | null>;
  /** Null while the player is not in a family. */
  play: OnlinePlay | null;
  picked: string | null;
  onPick: (game: string | null) => void;
  people: readonly (FamilyPerson & { online: boolean })[];
  nameOf: (id: string | null) => string | undefined;
  now: number;
  facts: FactsSource;
  onOpen: (game: string, id: string) => void;
  onBack: () => void;
  /** Signing in and joining the family, shown while the player is not in it. */
  setup: ReactNode;
  /** The phone's notifications, for the note while they are off. */
  push?: PushNoteControl;
}) {
  const [asking, setAsking] = useState<{ person: string | null } | null>(null);
  const [reveal, setReveal] = useState<string | null>(null);
  const page = useRef<View>(null);
  const target = useRef<View>(null);
  const still = useReduceMotion();
  const { scrollRef } = p;
  useEffect(() => {
    if (!reveal) return;
    const scroll = scrollRef.current;
    const row = target.current;
    if (scroll && row && page.current) {
      row.measureLayout(page.current, (_, y) => {
        // Leave room for the person's name or the Open to anyone heading.
        if (target.current === row) scroll.scrollTo({ y: Math.max(0, y - 80), animated: !still });
      });
    }
    const timer = setTimeout(() => setReveal(null), 2200);
    return () => clearTimeout(timer);
  }, [reveal, scrollRef, still]);
  const [more, setMore] = useState<readonly string[]>([]);
  const facts = useFacts(p.facts.games);
  const { play } = p;
  const name = (id: string | null) => p.nameOf(id) ?? t('Opponent');
  return (
    <View ref={page} style={styles.page} testID="online-page">
      <View style={hub.setupHeader}>
        <IconButton label={t('Back')} icon="arrow-back" testID="online-back" size={44} onPress={p.onBack} />
        <Text style={hub.setupTitle}>{t('Online')}</Text>
      </View>
      {!play
        ? p.setup
        : (() => {
            const shown = play.games.filter((g) => !p.picked || g.id === p.picked);
            const me = play.me;
            const withPerson = (person: string) =>
              shown.flatMap((game) =>
                game.live
                  .filter((g) => (g.invited !== null || g.status === 'playing') && involves(g, me) && otherOf(g, me) === person)
                  .map((live) => ({ game, live })),
              );
            const anyone = shown.flatMap((game) =>
              game.live.filter((g) => g.status === 'open' && g.invited === null).map((live) => ({ game, live })),
            );
            const row = ({ game, live }: { game: ListedGame; live: LiveGame }, person: string | null) => {
              const raised = person !== null;
              const busy = (key: string) => play.working === `${key}:${live.id}`;
              const off = play.working !== null;
              if (live.status === 'playing')
                return (
                  <GameRow
                    key={live.id}
                    testID={`online-row-${live.id}`}
                    rowRef={live.id === reveal ? target : undefined}
                    highlight={live.id === reveal}
                    title={game.name}
                    raised={raised}
                    detail={
                      live.toMove === me
                        ? `${t('Your move')} · ${t('waiting {time}', { time: waitedText(live.updatedAt, p.now) })}`
                        : t('{name}’s move', { name: name(live.toMove) })
                    }
                    onPress={() => p.onOpen(game.id, live.id)}
                  />
                );
              if (live.createdBy === me)
                return (
                  <GameRow
                    key={live.id}
                    testID={`online-game-${live.id}`}
                    rowRef={live.id === reveal ? target : undefined}
                    highlight={live.id === reveal}
                    title={game.name}
                    raised={raised}
                    detail={person ? t('Waiting for {name} to join', { name: name(person) }) : t('Waiting for someone to join')}
                    action={{
                      label: t('Cancel'),
                      testID: `online-cancel-${live.id}`,
                      busy: busy('cancel'),
                      disabled: off,
                      onPress: () => play.cancel(game.id, live.id),
                    }}
                  />
                );
              return (
                <GameRow
                  key={live.id}
                  testID={`online-game-${live.id}`}
                  title={game.name}
                  detail={person ? t('Wants to play with you') : t('Started by {name}', { name: name(live.createdBy) })}
                  highlight={!!person}
                  action={{
                    label: t('Join'),
                    testID: `online-join-${live.id}`,
                    primary: true,
                    busy: busy('join'),
                    disabled: off,
                    onPress: () => play.join(game.id, live.id, () => p.onOpen(game.id, live.id)),
                  }}
                />
              );
            };
            return (
              <>
                {p.push && <PushNote push={p.push} />}
                {play.problem && <Text style={styles.hint}>{play.problem}</Text>}
                {play.games.length > 1 && (
                  <View style={styles.chips} accessibilityRole="tablist">
                    <Chip label={t('All games')} on={!p.picked} testID="online-chip-all" onPress={() => p.onPick(null)} />
                    {play.games.map((g) => (
                      <Chip
                        key={g.id}
                        label={g.name}
                        on={p.picked === g.id}
                        testID={`online-chip-${g.id}`}
                        onPress={() => p.onPick(g.id)}
                      />
                    ))}
                  </View>
                )}
                {p.people.length === 0 ? (
                  <Text style={styles.hint}>{t('No one else is in the family yet. They join with the family code on their profile.')}</Text>
                ) : (
                  !shown.some((g) => g.live.length) && (
                    <Text style={styles.hint}>
                      {t('No online games yet. Ask someone to play: they get a notification, and the game waits here for both of you.')}
                    </Text>
                  )
                )}
                {/* Whoever has a game going with the player comes first, then the most recently online. */}
                {[...p.people]
                  .sort((a, b) => Number(withPerson(b.id).length > 0) - Number(withPerson(a.id).length > 0))
                  .map((person) => {
                    const games = withPerson(person.id);
                    const open = more.includes(person.id);
                    const ask = (
                      <Button
                        label={t('Ask {name} to play', { name: person.name })}
                        icon="person-add-outline"
                        testID={`online-ask-${person.id}`}
                        disabled={play.working !== null}
                        onPress={() => setAsking({ person: person.id })}
                      />
                    );
                    return (
                      <View key={person.id} style={styles.person} testID={`online-person-${person.id}`}>
                        <View style={styles.head}>
                          {person.avatar ? (
                            <Text style={styles.animal}>{person.avatar}</Text>
                          ) : (
                            <View style={styles.noAnimal} accessibilityElementsHidden />
                          )}
                          <View style={styles.grow}>
                            <Text style={styles.name}>{person.name}</Text>
                            <Text style={styles.hint}>{person.online ? t('Online now') : onlineText(person.lastSeenAt)}</Text>
                          </View>
                        </View>
                        {games.map((g) => row(g, person.id))}
                        <Pressable
                          testID={`online-more-${person.id}`}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: open }}
                          onPress={() => {
                            facts.start();
                            setMore((xs) => (open ? xs.filter((x) => x !== person.id) : [...xs, person.id]));
                          }}
                          style={styles.more}
                        >
                          <Text style={styles.moreText}>
                            {open ? t('Less about {name}', { name: person.name }) : t('More about {name}', { name: person.name })}
                          </Text>
                          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
                        </Pressable>
                        {open &&
                          (facts.state === 'failed' ? (
                            <Text style={styles.hint}>{t('The family’s games could not be loaded just now.')}</Text>
                          ) : facts.state ? (
                            <MemberFacts
                              person={person}
                              all={facts.state.all}
                              ratings={facts.state.ratings}
                              gameName={p.facts.gameName}
                              nameOf={(id) => (id === me ? t('You') : (p.nameOf(id) ?? t('A former member')))}
                              testID={`online-facts-${person.id}`}
                            />
                          ) : (
                            <Text style={styles.hint}>{t('Loading…')}</Text>
                          ))}
                        {ask}
                      </View>
                    );
                  })}
                {anyone.length > 0 && (
                  <View style={styles.anyone} testID="online-anyone">
                    <Text style={styles.label}>{t('Open to anyone')}</Text>
                    {anyone.map((g) => row(g, null))}
                  </View>
                )}
                <Button
                  label={t('Start a game anyone can join')}
                  icon="add"
                  testID="online-open-anyone"
                  disabled={play.working !== null}
                  onPress={() => setAsking({ person: null })}
                />
                {asking && (
                  <AskSheet
                    play={play}
                    person={asking.person === null ? null : { id: asking.person, name: name(asking.person) }}
                    picked={p.picked}
                    onClose={(id) => {
                      setAsking(null);
                      setReveal(id);
                    }}
                  />
                )}
              </>
            );
          })()}
    </View>
  );
}

/** Whether `me` sits in the game, or it is addressed to them, or they opened it. */
const involves = (g: LiveGame, me: string) => g.seats.includes(me) || g.invited === me || g.createdBy === me;

/** The family's finished games, loaded once, the first time someone's facts are opened. */
function useFacts(games: FactsSource['games']) {
  const [state, setState] = useState<{ all: readonly FamilyGame[]; ratings: RatedGames } | 'failed' | null>(null);
  const started = useRef(false);
  const start = () => {
    if (started.current) return;
    started.current = true;
    Promise.all(games.map(async (g) => [g.id, await g.family()] as const)).then(
      (loads) => setState({ all: loads.flatMap(([, l]) => l.games), ratings: ratedGames(loads) }),
      () => setState('failed'),
    );
  };
  return { state, start };
}

/** Asking someone to play, or opening a game for anyone: the game, then the side where the game has sides, then Ask. */
function AskSheet(p: {
  play: OnlinePlay;
  person: { id: string; name: string } | null;
  picked: string | null;
  onClose: (id: string | null) => void;
}) {
  const { play } = p;
  const [game, setGame] = useState<string | null>(p.picked);
  const [side, setSide] = useState<0 | 1>(0);
  const [options, setOptions] = useState<AskOptions>({});
  const [sent, setSent] = useState<{ game: string; id: string } | null>(null);
  const chosen = play.games.find((g) => g.id === game);
  const live = sent && play.games.find((g) => g.id === sent.game)?.live.find((g) => g.id === sent.id);
  const close = () => p.onClose(live?.id ?? null);
  return (
    <Sheet
      visible
      title={p.person ? t('Ask {name} to play', { name: p.person.name }) : t('Start a game anyone can join')}
      onClose={close}
      testID="ask-sheet"
    >
      <View style={styles.sheet}>
        {sent && live ? (
          <>
            <Text style={styles.sentTitle}>
              {p.person
                ? t('{name} is asked to play {game}', { name: p.person.name, game: chosen?.name ?? '' })
                : t('Waiting for someone to join')}
            </Text>
            <Text style={styles.hint}>
              {p.person
                ? t('{name} gets a notification. The game waits on the Online page, and comes to your inbox when it’s your move.', {
                    name: p.person.name,
                  })
                : t('Anyone in the family can join it from the Online page. It comes to your inbox when it’s your move.')}
            </Text>
            <View style={styles.buttons}>
              <Button label={t('Done')} variant="primary" testID="ask-done" flex onPress={close} />
              <Button
                label={t('Cancel invitation')}
                testID="ask-cancel"
                flex
                busy={play.working === `cancel:${sent.id}`}
                disabled={play.working !== null}
                onPress={() => play.cancel(sent.game, sent.id)}
              />
            </View>
          </>
        ) : (
          <>
            <Text style={styles.label}>{t('Which game?')}</Text>
            <View style={styles.games}>
              {play.games.map((g) => (
                <Chip
                  key={g.id}
                  label={g.name}
                  on={game === g.id}
                  testID={`ask-game-${g.id}`}
                  onPress={() => {
                    setGame(g.id);
                    setSide(0);
                    setOptions({});
                  }}
                />
              ))}
            </View>
            {chosen?.sides && (
              <>
                <Text style={styles.hint}>{t(chosen.sides.first)}</Text>
                <View style={styles.buttons}>
                  {chosen.sides.labels.map((label, i) => (
                    <Chip key={label} label={t(label)} on={side === i} testID={`ask-side-${i}`} onPress={() => setSide(i as 0 | 1)} />
                  ))}
                </View>
              </>
            )}
            {chosen?.AskOptions && (
              <chosen.AskOptions
                key={chosen.id}
                me={play.me}
                invited={p.person?.id ?? null}
                load={play.loaded(chosen.id)}
                side={side}
                onSide={setSide}
                value={options}
                onChange={setOptions}
              />
            )}
            <Button
              label={
                !chosen
                  ? t('Pick a game')
                  : p.person
                    ? t('Ask {name} to play {game}', { name: p.person.name, game: chosen.name })
                    : t('Start the game')
              }
              variant="primary"
              testID="ask-send"
              disabled={!chosen || play.working !== null}
              busy={play.working === 'ask'}
              onPress={async () => {
                if (!chosen) return;
                const id = await play.ask(chosen.id, side, p.person?.id ?? null, options);
                if (id) setSent({ game: chosen.id, id });
              }}
            />
          </>
        )}
      </View>
    </Sheet>
  );
}

function Chip(p: { label: string; on: boolean; testID: string; onPress: () => void }) {
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="tab"
      accessibilityState={{ selected: p.on }}
      onPress={p.onPress}
      style={({ pressed }) => [styles.chip, p.on && styles.chipOn, pressed && styles.pressed]}
    >
      <Text style={[styles.chipText, p.on && styles.chipTextOn]}>{p.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { gap: 14 },
  hint: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.textMuted },
  label: { fontFamily: fonts.bold, fontSize: 13, letterSpacing: 0.8, textTransform: 'uppercase', color: colors.textMuted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  chipTextOn: { color: colors.accentInk },
  pressed: { opacity: 0.7 },
  person: { backgroundColor: colors.surface, borderRadius: radius.md, padding: 12, gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  animal: { width: 44, fontSize: 30, textAlign: 'center' },
  noAnimal: { width: 40, height: 40, marginHorizontal: 2, borderRadius: 20, borderWidth: 2, borderColor: colors.border },
  grow: { flex: 1, gap: 2 },
  name: { fontFamily: fonts.heavy, fontSize: 18, color: colors.text },
  more: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
  moreText: { fontFamily: fonts.medium, fontSize: 14, color: colors.textMuted },
  anyone: { gap: 8 },
  sheet: { gap: 12, paddingBottom: 8 },
  games: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sentTitle: { fontFamily: fonts.bold, fontSize: 18, color: colors.text },
});
