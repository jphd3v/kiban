import { ReactNode, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FamilyStats, type FamilyPerson } from './FamilyStats';
import { OwnFitCard } from './OwnFitCard';
import type { OwnFit } from '../learn/own';
import { ownBotOn } from '../results/ownBot';
import type { FamilyLoad } from '../results/family';
import { newestFirst, summarize, type GameStat, type StatsLoad, type Summary, type Tally } from '../results/stats';
import { IconButton } from '../ui/Buttons';
import { language, t } from '../ui/i18n';
import { styles as hub } from '../ui/hub/styles';
import { colors, fonts, radius } from '../ui/theme';

/** One game as Stats lists it. */
export interface StatsGame {
  id: string;
  /** The game's name, already translated. */
  name: string;
  load: () => Promise<StatsLoad>;
  /** What only this game shows above its counts, such as Go's rank. */
  header?: ReactNode;
  /** The game's own list of finished games, in place of the shared one. */
  list?: ReactNode;
  /** The family's finished online games of this game, for the Family tab. */
  family?: () => Promise<FamilyLoad>;
  /** How well the player's own bot knows them, when the game has one. */
  ownFit?: () => Promise<OwnFit | null>;
}

export interface StatsPageProps {
  games: readonly StatsGame[];
  /** The game to show first; null for all games. A build of one game always shows it. */
  initial: string | null;
  /** A family member's name, by their id. */
  nameOf: (member: string) => string | undefined;
  onBack: () => void;
  /** Opens a finished game on its board: at its end, to step through its moves. Without it the rows are only read. */
  onOpen?: (game: GameStat) => void;
  /** The player's family, for the Family tab; without it there is no tab. */
  family?: {
    me: string;
    people: readonly FamilyPerson[];
    lookup?: (ids: readonly string[]) => Promise<readonly FamilyPerson[]>;
    /** Opens the Online page, which lists the members in place of the Family tab's All games. */
    onPeople?: () => void;
  };
}

/** The player's results: every game together, or one game's counts by way of play and its finished games. */
export function StatsPage(p: StatsPageProps) {
  const [picked, setPicked] = useState<string | null>(p.games.length === 1 ? p.games[0].id : p.initial);
  const [loads, setLoads] = useState<Record<string, StatsLoad> | null>(null);
  const games = useRef(p.games);
  games.current = p.games;
  const ids = p.games.map((g) => g.id).join(',');
  useEffect(() => {
    let live = true;
    void Promise.all(games.current.map(async (g) => [g.id, await g.load()] as const)).then((entries) => {
      if (live) setLoads(Object.fromEntries(entries));
    });
    return () => {
      live = false;
    };
  }, [ids]);

  const [tab, setTab] = useState<'you' | 'family'>('you');
  const game = p.games.find((g) => g.id === picked);
  const family = p.family;
  return (
    <View style={styles.page} testID="stats">
      <View style={hub.setupHeader}>
        <IconButton label={t('Back')} icon="arrow-back" testID="stats-back" size={44} onPress={p.onBack} />
        <Text style={hub.setupTitle}>{t('Stats')}</Text>
      </View>
      {family && (
        <View style={styles.tabs} accessibilityRole="tablist">
          <Tab label={t('You')} on={tab === 'you'} testID="stats-tab-you" onPress={() => setTab('you')} />
          <Tab label={t('Family')} on={tab === 'family'} testID="stats-tab-family" onPress={() => setTab('family')} />
        </View>
      )}
      {p.games.length > 1 && (
        // Every game's button in view at once, wrapping onto more lines, so none hides past the edge.
        <View style={styles.chips} accessibilityRole="tablist">
          <Chip label={t('All games')} on={picked === null} testID="stats-game-all" onPress={() => setPicked(null)} />
          {p.games.map((g) => (
            <Chip key={g.id} label={g.name} on={picked === g.id} testID={`stats-game-${g.id}`} onPress={() => setPicked(g.id)} />
          ))}
        </View>
      )}
      {family && tab === 'family' ? (
        <FamilyStats
          games={p.games.flatMap((g) => (g.family ? [{ id: g.id, name: g.name, family: g.family }] : []))}
          picked={picked}
          me={family.me}
          people={family.people}
          lookup={family.lookup}
          onPeople={family.onPeople}
        />
      ) : !loads ? (
        <Text style={styles.hint}>{t('Loading…')}</Text>
      ) : game ? (
        <GameStats game={game} load={loads[game.id]} nameOf={p.nameOf} onOpen={p.onOpen} />
      ) : (
        <AllGames games={p.games} loads={loads} onPick={setPicked} />
      )}
    </View>
  );
}

function Tab(p: { label: string; on: boolean; testID: string; onPress: () => void }) {
  return (
    <Pressable
      style={[styles.tab, p.on && styles.tabOn]}
      accessibilityRole="tab"
      accessibilityState={{ selected: p.on }}
      testID={p.testID}
      onPress={p.onPress}
    >
      <Text style={[styles.chipText, p.on && styles.chipTextOn]}>{p.label}</Text>
    </Pressable>
  );
}

function Chip(p: { label: string; on: boolean; testID: string; onPress: () => void }) {
  return (
    <Pressable
      style={[styles.chip, p.on && styles.chipOn]}
      accessibilityRole="tab"
      accessibilityState={{ selected: p.on }}
      testID={p.testID}
      onPress={p.onPress}
    >
      <Text style={[styles.chipText, p.on && styles.chipTextOn]}>{p.label}</Text>
    </Pressable>
  );
}

const played = (s: Tally) => s.won + s.lost + s.drawn + s.left;
const tallyText = (s: Tally) => t('Won {won} · Lost {lost} · Drawn {drawn} · Left {left}', { ...s });
const gamesText = (n: number) => (n === 1 ? t('1 game') : t('{n} games', { n }));

function AllGames(p: { games: readonly StatsGame[]; loads: Record<string, StatsLoad>; onPick: (id: string) => void }) {
  const each = p.games.map((g) => ({ g, s: summarize(p.loads[g.id]) }));
  const all = each.reduce<Tally>(
    (sum, { s }) => ({
      won: sum.won + s.all.won,
      lost: sum.lost + s.all.lost,
      drawn: sum.drawn + s.all.drawn,
      left: sum.left + s.all.left,
    }),
    { won: 0, lost: 0, drawn: 0, left: 0 },
  );
  const shared = each.reduce((n, { s }) => n + s.faceToFace, 0);
  return (
    <>
      <View style={styles.card} testID="stats-all">
        <Text style={styles.big}>{gamesText(played(all) + shared)}</Text>
        {shared > 0 && <Text style={styles.hint}>{t('{n} face to face', { n: shared })}</Text>}
        {(!shared || played(all) > 0) && <Text style={styles.hint}>{tallyText(all)}</Text>}
      </View>
      <Text style={styles.label}>{t('By game')}</Text>
      <View style={styles.list}>
        {each.map(({ g, s }, i) => (
          <Pressable
            key={g.id}
            style={[styles.row, i > 0 && styles.rowLine]}
            accessibilityRole="button"
            testID={`stats-row-${g.id}`}
            onPress={() => p.onPick(g.id)}
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{g.name}</Text>
              <Text style={styles.hint}>
                {played(s.all) > 0
                  ? tallyText(s.all)
                  : s.faceToFace
                    ? t('{n} face to face', { n: s.faceToFace })
                    : t('No finished games yet')}
              </Text>
            </View>
          </Pressable>
        ))}
      </View>
    </>
  );
}

function GameStats(p: {
  game: StatsGame;
  load: StatsLoad;
  nameOf: (member: string) => string | undefined;
  onOpen?: (game: GameStat) => void;
}) {
  const s = summarize(p.load);
  const games = newestFirst(p.load.games);
  if (games.length === 0 && s.earlier === 0)
    return (
      <>
        {p.game.header}
        <View style={[styles.card, styles.empty]} testID="stats-empty">
          <Text style={styles.rowTitle}>{t('No finished games yet')}</Text>
          <Text style={[styles.hint, styles.center]}>{t('Games you finish against the bot, on this device or online show here.')}</Text>
        </View>
      </>
    );
  return (
    <>
      {p.game.header}
      {(played(s.all) > 0 || !s.faceToFace) && <Counts summary={s} />}
      {p.load.onlineMissing && (
        <Text style={styles.hint}>{t('Online games could not be loaded just now. These are the games on this device.')}</Text>
      )}
      {(played(s.bot) > 0 || s.earlier > 0) && (
        <Section label={t('Against the bot')}>
          <View style={styles.card}>
            <Text style={styles.rowTitle} testID="stats-bot">
              {tallyText(s.bot)}
            </Text>
            {s.earlier > 0 && <Text style={styles.hint}>{t('{n} of them from before games were listed.', { n: s.earlier })}</Text>}
          </View>
        </Section>
      )}
      {played(s.ownBot) > 0 && (
        <Section label={t('Against your own bot')}>
          <View style={styles.card}>
            <Text style={styles.rowTitle} testID="stats-own-bot">
              {tallyText(s.ownBot)}
            </Text>
          </View>
        </Section>
      )}
      {p.game.ownFit && ownBotOn(p.game.id) && (
        <Section label={t('How well your own bot knows you')}>
          <OwnFitCard run={p.game.ownFit} />
        </Section>
      )}
      {s.opponents.size > 0 && (
        <Section label={t('Online')}>
          <View style={styles.list}>
            {[...s.opponents].map(([id, o], i) => {
              const name = p.nameOf(id) ?? t('A former member');
              return (
                <View key={id} style={[styles.row, i > 0 && styles.rowLine]} testID={`stats-opponent-${id}`}>
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle}>{name}</Text>
                    <Text style={styles.hint}>
                      {t('You {you} · {name} {them}', { you: o.won, name, them: o.lost })}
                      {o.drawn > 0 ? ` · ${t('Drawn {n}', { n: o.drawn })}` : ''}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </Section>
      )}
      {s.faceToFace > 0 && (
        <Section label={t('On this device')}>
          <View style={styles.card}>
            <Text style={styles.rowTitle} testID="stats-face-to-face">
              {t('{n} face to face', { n: s.faceToFace })}
            </Text>
            <Text style={styles.hint}>{t('They count for no one, as nobody is asked who played.')}</Text>
          </View>
        </Section>
      )}
      {p.game.list ??
        (games.length > 0 && (
          <Section label={t('Finished games')}>
            <View style={styles.list}>
              {games.map((g, i) => (
                <GameRow key={g.id} game={g} line={i > 0} nameOf={p.nameOf} onOpen={p.onOpen} />
              ))}
            </View>
            {s.earlier > 0 && (
              <Text style={[styles.hint, styles.center]}>
                {t('Games from before games were listed are counted above but have no rows.')}
              </Text>
            )}
          </Section>
        ))}
    </>
  );
}

function Counts({ summary: s }: { summary: Summary }) {
  const cells: [string, number][] = [
    [t('Wins'), s.all.won],
    [t('Losses'), s.all.lost],
    [t('Draws'), s.all.drawn],
    [t('Left'), s.all.left],
  ];
  return (
    <View style={styles.card} testID="stats-counts">
      <View style={styles.counts}>
        {cells.map(([label, n]) => (
          <View key={label} style={styles.count} accessible accessibilityLabel={`${label} ${n}`}>
            <Text style={styles.big}>{n}</Text>
            <Text style={styles.hint}>{label}</Text>
          </View>
        ))}
      </View>
      {s.all.left > 0 && <Text style={styles.hint}>{t('Left: games you started a new one over.')}</Text>}
    </View>
  );
}

function Section(p: { label: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.label}>{p.label}</Text>
      {p.children}
    </View>
  );
}

const outcomeText = (g: GameStat) =>
  g.outcome === 'won'
    ? t('Won')
    : g.outcome === 'lost'
      ? t('Lost')
      : g.outcome === 'drawn'
        ? t('Drawn')
        : g.outcome === 'left'
          ? t('Left')
          : '–';

function GameRow(p: { game: GameStat; line: boolean; nameOf: (member: string) => string | undefined; onOpen?: (game: GameStat) => void }) {
  const g = p.game;
  const title =
    g.mode === 'bot'
      ? g.ownBot
        ? t('Against your own bot')
        : t('Against the bot')
      : g.mode === 'online'
        ? t('Online with {name}', { name: (g.opponent && p.nameOf(g.opponent)) ?? t('a former member') })
        : t('Face to face');
  const details = [
    g.moves === 1 ? t('1 move') : t('{n} moves', { n: g.moves }),
    g.playMs !== null && g.playMs >= 60_000 ? t('{n} min', { n: Math.round(g.playMs / 60_000) }) : null,
    new Date(g.endedAt).toLocaleDateString(language(), { day: 'numeric', month: 'short' }),
  ].filter(Boolean);
  return (
    <Pressable
      style={({ pressed }) => [styles.row, p.line && styles.rowLine, pressed && styles.pressed]}
      testID={`stats-game-row-${g.id}`}
      accessible
      accessibilityRole={p.onOpen ? 'button' : undefined}
      accessibilityLabel={[p.onOpen ? t('Replay') : null, g.outcome ? outcomeText(g) : null, title, details.join(', ')]
        .filter(Boolean)
        .join('. ')}
      disabled={!p.onOpen}
      onPress={() => p.onOpen?.(g)}
    >
      {g.outcome && (
        <Text style={[styles.pill, g.outcome === 'won' && styles.pillWon, g.outcome === 'lost' && styles.pillLost]}>{outcomeText(g)}</Text>
      )}
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.hint}>{details.join(' · ')}</Text>
        {p.onOpen && <Text style={styles.replay}>{t('Replay')}</Text>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  replay: { fontFamily: fonts.semibold, color: colors.accent, fontSize: 14 },
  page: { gap: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tabs: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.pill, padding: 4 },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  tabOn: { backgroundColor: colors.accent },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  chipTextOn: { color: colors.accentInk },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: 16, gap: 8 },
  empty: { alignItems: 'center', paddingVertical: 28 },
  center: { textAlign: 'center' },
  big: { fontFamily: fonts.heavy, fontSize: 28, color: colors.text },
  counts: { flexDirection: 'row' },
  count: { flex: 1, alignItems: 'center', gap: 2 },
  section: { gap: 8 },
  label: { fontFamily: fonts.semibold, fontSize: 15, color: colors.textMuted },
  list: { backgroundColor: colors.surface, borderRadius: radius.md, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56 },
  pressed: { opacity: 0.6 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: fonts.bold, fontSize: 16, color: colors.text },
  hint: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.textMuted },
  pill: {
    width: 64,
    textAlign: 'center',
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    fontFamily: fonts.bold,
    fontSize: 13,
    color: colors.textMuted,
  },
  pillWon: { backgroundColor: colors.accent, borderColor: colors.accent, color: colors.accentInk },
  pillLost: { backgroundColor: colors.surfaceRaised, borderColor: colors.surfaceRaised, color: colors.text },
});
