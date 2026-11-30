import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  headToHead,
  lastOnline,
  mostGames,
  mostImproved,
  playerFacts,
  RANKED_AFTER,
  ratedGames,
  topPlayers,
  type FamilyGame,
  type FamilyLoad,
  type RatedGames,
} from '../results/family';
import { language, t } from '../ui/i18n';
import { colors, fonts, radius } from '../ui/theme';

/** A family member as the Family tab shows them. */
export interface FamilyPerson {
  id: string;
  name: string;
  avatar: string | null;
  lastSeenAt?: string | null;
  joinedAt?: string | null;
}

export interface FamilyStatsProps {
  /** Each game that has online play: its id, its name already translated, and its family games. */
  games: readonly { id: string; name: string; family: () => Promise<FamilyLoad> }[];
  /** The game picked; null for the players of every game. */
  picked: string | null;
  me: string;
  people: readonly FamilyPerson[];
  /** Names the members the family's games name that `people` lacks. */
  lookup?: (ids: readonly string[]) => Promise<readonly FamilyPerson[]>;
  /** Opens the Online page, which lists the members: All games then leads there instead of listing them here. */
  onPeople?: () => void;
}

/** The family's online results: one game's top players and more, or every member's facts. */
export function FamilyStats(p: FamilyStatsProps) {
  const [loads, setLoads] = useState<Record<string, FamilyLoad> | 'failed' | null>(null);
  // Members the games name whom the family on the phone hasn't loaded, fetched once the games are in.
  const [found, setFound] = useState<readonly FamilyPerson[]>([]);
  const lookup = useRef(p.lookup);
  lookup.current = p.lookup;
  const ids = p.games.map((g) => g.id).join(',');
  const games = useRef(p.games);
  games.current = p.games;
  const people = useRef(p.people);
  people.current = p.people;
  useEffect(() => {
    let live = true;
    Promise.all(games.current.map(async (g) => [g.id, await g.family()] as const)).then(
      (entries) => {
        if (!live) return;
        setLoads(Object.fromEntries(entries));
        const known = new Set(people.current.map((x) => x.id));
        const named = entries.flatMap(([, l]) => l.games.flatMap((g) => g.players.filter((x): x is string => !!x && !known.has(x))));
        const missing = [...new Set(named)];
        if (missing.length && lookup.current)
          void lookup.current(missing).then(
            (xs) => live && setFound(xs),
            () => {},
          );
      },
      () => live && setLoads('failed'),
    );
    return () => {
      live = false;
    };
  }, [ids]);
  const person = useMemo(() => new Map([...found, ...p.people].map((x) => [x.id, x])), [found, p.people]);
  const nameOf = (id: string | null) => (id === p.me ? t('You') : ((id && person.get(id)?.name) ?? t('A former member')));
  const who = (id: string | null) => {
    const animal = id ? person.get(id)?.avatar : null;
    return animal ? `${animal} ${nameOf(id)}` : nameOf(id);
  };

  if (loads === null) return <Text style={styles.hint}>{t('Loading…')}</Text>;
  if (loads === 'failed') return <Text style={styles.hint}>{t('The family’s games could not be loaded just now.')}</Text>;
  const all = Object.values(loads).flatMap((l) => l.games);
  const load = p.picked ? loads[p.picked] : undefined;
  return (
    <>
      {load && <GameBoard load={load} who={who} />}
      {!p.picked && p.onPeople ? (
        <View style={[styles.card, styles.center]}>
          <Text style={styles.hint}>{t('Pick a game for its top players, who played most this month and who has played whom.')}</Text>
          <Pressable testID="family-stats-people" accessibilityRole="button" onPress={p.onPeople} hitSlop={8} style={styles.peopleLink}>
            <Text style={styles.link}>{t('Everyone in the family is on the Online page')} ›</Text>
          </Pressable>
        </View>
      ) : (
        (!p.picked || p.games.length === 1) && (
          <Players
            {...p}
            people={[...p.people, ...found.filter((x) => !p.people.some((y) => y.id === x.id))]}
            games={p.games}
            all={all}
            ratings={ratedGames(Object.entries(loads))}
            nameOf={nameOf}
          />
        )
      )}
    </>
  );
}

function GameBoard({ load, who }: { load: FamilyLoad; who: (id: string | null) => string }) {
  if (load.games.length === 0 && !load.ratings?.length)
    return (
      <View style={[styles.card, styles.center]} testID="family-empty">
        <Text style={styles.hint}>{t('No online games in the family yet.')}</Text>
      </View>
    );
  const { ranked, unranked } = topPlayers(load.games);
  const busiest = mostGames(load.games, new Date()).slice(0, 3);
  const improved = mostImproved(load.games);
  const table = headToHead(load.games);
  const faced = gridMembers(load.games);
  const met = (a: string, b: string) => load.games.some((g) => g.players.includes(a) && g.players.includes(b));
  return (
    <>
      <Section label={t('Top players')}>
        <View style={styles.list} testID="family-top">
          {load.ratings
            ? load.ratings.map((r, i) => (
                <Row key={r.member} rank={i + 1} name={who(r.member)} detail={r.rank} line={i > 0} testID={`family-top-${r.member}`} />
              ))
            : ranked.map((s, i) => (
                <Row
                  key={s.member}
                  rank={i + 1}
                  name={who(s.member)}
                  detail={t('Won {won} of {games} · {rate}%', { won: s.won, games: s.games, rate: Math.round(s.rate * 100) })}
                  line={i > 0}
                  testID={`family-top-${s.member}`}
                />
              ))}
          {!load.ratings && unranked.length > 0 && (
            <Text style={[styles.hint, styles.pad, ranked.length > 0 && styles.line]} testID="family-unranked">
              {t('Not ranked yet, under {n} games: {names}', { n: RANKED_AFTER, names: namesText(unranked.map((s) => who(s.member))) })}
            </Text>
          )}
        </View>
      </Section>
      <View style={styles.pair}>
        {busiest.length > 0 && (
          <View style={[styles.card, styles.half]} testID="family-busiest">
            <Text style={styles.label}>{t('Most games this month')}</Text>
            {busiest.map((b) => (
              <Text key={b.member} style={styles.value}>
                {who(b.member)} · {b.games}
              </Text>
            ))}
          </View>
        )}
        {improved && (
          <View style={[styles.card, styles.half]} testID="family-improved">
            <Text style={styles.label}>{t('Most improved')}</Text>
            <Text style={styles.value}>{who(improved.member)}</Text>
            <Text style={styles.hint}>{t('Won {after} of the last 10, {before} of the 10 before', improved)}</Text>
          </View>
        )}
      </View>
      {faced.length > 1 && (
        <Section label={t('Who has played whom')}>
          <View style={styles.card} testID="family-grid">
            <View style={styles.gridRow}>
              <Text style={styles.gridName} />
              {faced.map((b, i) => (
                <Text key={b} style={[styles.gridCell, styles.gridHead]} accessibilityLabel={who(b)}>
                  {i + 1}
                </Text>
              ))}
            </View>
            {faced.map((a, i) => (
              <View key={a} style={styles.gridRow}>
                <Text style={styles.gridName} numberOfLines={1}>
                  {i + 1} {who(a)}
                </Text>
                {faced.map((b) => (
                  <Text key={b} style={[styles.gridCell, a === b && styles.gridSelf]} testID={`family-grid-${a}-${b}`}>
                    {a === b ? '·' : met(a, b) ? `${table.get(a)?.get(b) ?? 0}–${table.get(b)?.get(a) ?? 0}` : '–'}
                  </Text>
                ))}
              </View>
            ))}
            <Text style={styles.hint}>{t('Each row’s wins against each column.')}</Text>
          </View>
        </Section>
      )}
    </>
  );
}

/**
 * The members of the grid: up to six, taken from the pairs who have played each other most, so its cells
 * hold games. Numbers head its columns, as names may share a first word.
 */
function gridMembers(games: readonly FamilyGame[]): string[] {
  const pairs = new Map<string, { a: string; b: string; n: number }>();
  for (const g of games) {
    const [a, b] = g.players;
    if (!a || !b) continue;
    const key = [a, b].sort().join(' ');
    const pair = pairs.get(key) ?? { a, b, n: 0 };
    pair.n += 1;
    pairs.set(key, pair);
  }
  const members: string[] = [];
  for (const { a, b } of [...pairs.values()].sort((x, y) => y.n - x.n)) {
    const add = [a, b].filter((m) => !members.includes(m));
    if (members.length + add.length > 6) continue;
    members.push(...add);
  }
  return members;
}

/** Up to five names, then how many more. */
const namesText = (names: readonly string[]) =>
  names.length <= 5 ? names.join(', ') : t('{names} and {n} more', { names: names.slice(0, 4).join(', '), n: names.length - 4 });

/** When a member was last online, in whole days, never the hour. */
export const onlineText = (seenAt: string | null | undefined) => {
  const l = lastOnline(seenAt, new Date());
  if (!l) return t('Not online yet');
  if (l.kind === 'today') return t('Online today');
  if (l.kind === 'yesterday') return t('Online yesterday');
  if (l.kind === 'days') return t('Online {n} days ago', { n: l.n });
  if (l.kind === 'weeks') return t('Online {n} weeks ago', { n: l.n });
  return t('Online over a month ago');
};

const dayText = (at: string) => new Date(at).toLocaleDateString(language(), { day: 'numeric', month: 'short' });

function Players(
  p: FamilyStatsProps & {
    all: readonly FamilyGame[];
    ratings: RatedGames;
    nameOf: (id: string | null) => string;
  },
) {
  const gameName = (id: string) => p.games.find((g) => g.id === id)?.name ?? id;
  const people = [...p.people].sort(
    (a, b) =>
      (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? '') || (a.id === p.me ? -1 : b.id === p.me ? 1 : a.name.localeCompare(b.name)),
  );
  return (
    <Section label={t('Players')}>
      {people.map((x) => {
        return (
          <View key={x.id} style={[styles.card, x.id === p.me && styles.mine]} testID={`family-player-${x.id}`}>
            <View style={styles.head}>
              {x.avatar ? <Text style={styles.animal}>{x.avatar}</Text> : <View style={styles.noAnimal} accessibilityElementsHidden />}
              <View style={styles.grow}>
                <Text style={styles.name}>{x.id === p.me ? t('{name} (you)', { name: x.name }) : x.name}</Text>
                <Text style={styles.hint} testID={`family-seen-${x.id}`}>
                  {onlineText(x.lastSeenAt)}
                </Text>
              </View>
            </View>
            <MemberFacts person={x} all={p.all} ratings={p.ratings} gameName={gameName} nameOf={p.nameOf} />
          </View>
        );
      })}
    </Section>
  );
}

/** What the family's finished online games tell of one member: when they joined, their games, the game they play most, their rank in each game with ratings and their last game. */
export function MemberFacts(p: {
  person: FamilyPerson;
  all: readonly FamilyGame[];
  ratings: RatedGames;
  gameName: (id: string) => string;
  nameOf: (id: string | null) => string;
  testID?: string;
}) {
  const x = p.person;
  const facts = playerFacts(p.all, x.id);
  const cells: [string, string][] = [
    [t('Joined'), x.joinedAt ? new Date(x.joinedAt).toLocaleDateString(language(), { month: 'long', year: 'numeric' }) : '–'],
    [t('Online games'), String(facts.games)],
    [t('Plays most'), facts.playsMost ? p.gameName(facts.playsMost) : '–'],
    ...p.ratings.map(({ game, ratings }): [string, string] => [
      p.gameName(game),
      ratings.find((r) => r.member === x.id)?.rank ?? t('No rank yet'),
    ]),
  ];
  return (
    <View testID={p.testID}>
      <View style={styles.facts}>
        {cells.map(([label, value]) => (
          <View key={label} style={styles.fact}>
            <Text style={styles.hint}>{label}</Text>
            <Text style={styles.value}>{value}</Text>
          </View>
        ))}
      </View>
      {facts.last && (
        <Text style={[styles.hint, styles.line, styles.top]}>
          {t('Last game: {game} with {name}, {date}', {
            game: p.gameName(facts.last.game),
            name: p.nameOf(facts.last.opponent),
            date: dayText(facts.last.endedAt),
          })}
        </Text>
      )}
    </View>
  );
}

function Section(p: { label: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>{p.label}</Text>
      {p.children}
    </View>
  );
}

function Row(p: { rank: number; name: string; detail: string; line: boolean; testID: string }) {
  return (
    <View style={[styles.row, p.line && styles.line]} testID={p.testID} accessible accessibilityLabel={`${p.rank}. ${p.name}. ${p.detail}`}>
      <Text style={styles.rank}>{p.rank}</Text>
      <View style={styles.grow}>
        <Text style={styles.value}>{p.name}</Text>
        <Text style={styles.hint}>{p.detail}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  sectionLabel: { fontFamily: fonts.semibold, fontSize: 15, color: colors.textMuted },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: 16, gap: 8 },
  mine: { borderWidth: 1, borderColor: colors.border },
  center: { alignItems: 'center' },
  list: { backgroundColor: colors.surface, borderRadius: radius.md, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pad: { paddingHorizontal: 16, paddingVertical: 12 },
  top: { paddingTop: 10 },
  rank: { width: 22, fontFamily: fonts.heavy, fontSize: 18, color: colors.accent },
  grow: { flex: 1, gap: 2 },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  peopleLink: { minHeight: 44, justifyContent: 'center' },
  link: { fontFamily: fonts.semibold, fontSize: 15, color: colors.accent },
  half: { flexGrow: 1, flexBasis: 150 },
  label: { fontFamily: fonts.semibold, fontSize: 14, color: colors.textMuted },
  value: { fontFamily: fonts.bold, fontSize: 16, color: colors.text },
  hint: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.textMuted },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  animal: { width: 48, fontSize: 34, textAlign: 'center' },
  // A member without an animal gets the empty disc their game cards show.
  noAnimal: { width: 44, height: 44, marginHorizontal: 2, borderRadius: 22, borderWidth: 2, borderColor: colors.border },
  name: { fontFamily: fonts.heavy, fontSize: 18, color: colors.text },
  facts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  fact: { width: '50%', gap: 2 },
  gridRow: { flexDirection: 'row', alignItems: 'center', minHeight: 32 },
  gridHead: { fontFamily: fonts.bold, color: colors.textMuted },
  gridName: { width: 112, fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  gridCell: { flex: 1, textAlign: 'center', fontFamily: fonts.regular, fontSize: 15, color: colors.text },
  gridSelf: { color: colors.border },
});
