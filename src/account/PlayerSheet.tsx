import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { memberRecord, type FamilyLoad } from '../results/family';
import { summarize, type StatsLoad, type Tally } from '../results/stats';
import { t } from '../ui/i18n';
import { TextLink } from '../ui/Menu';
import { Sheet } from '../ui/Sheet';
import { colors, fonts, radius } from '../ui/theme';

/** Whose card is open: the phone's player, the bot, or a family member in an online game. */
export type CardOf =
  | { kind: 'you'; name: string; avatar: string | null }
  | { kind: 'bot' }
  | { kind: 'member'; id: string; name: string; avatar: string | null };

/**
 * A player's card in one game, opened from their picture over the board: the phone's player with
 * their results in this game, the bot with the player's results against it, or a family member with
 * their online results in this game and those against the player. Face to face no one is asked who
 * plays, so there is no card.
 */
export function PlayerSheet(p: {
  card: CardOf | null;
  /** The game's name. */
  game: string;
  /** The player's id in the family, for the games between them and a member. */
  me: string | null;
  loadStats: () => Promise<StatsLoad>;
  loadFamily: () => Promise<FamilyLoad>;
  onClose: () => void;
  onStats?: () => void;
  onProfile?: () => void;
}) {
  const card = p.card;
  const [stats, setStats] = useState<StatsLoad | 'failed' | null>(null);
  const [family, setFamily] = useState<FamilyLoad | 'failed' | null>(null);
  // Loaded once each time a card opens, however often the game behind it redraws.
  const load = useRef({ stats: p.loadStats, family: p.loadFamily });
  load.current = { stats: p.loadStats, family: p.loadFamily };
  useEffect(() => {
    if (!card) return;
    let live = true;
    if (card.kind === 'member')
      void load.current.family().then(
        (f) => live && setFamily(f),
        () => live && setFamily('failed'),
      );
    else
      void load.current.stats().then(
        (s) => live && setStats(s),
        () => live && setStats('failed'),
      );
    return () => {
      live = false;
    };
  }, [card]);

  const tally = (x: Tally) => t('Won {won} · Lost {lost} · Drawn {drawn} · Left {left}', x);
  const summary = stats && stats !== 'failed' ? summarize(stats) : null;
  const rows: [string, string][] =
    !card || card.kind === 'member'
      ? []
      : summary
        ? card.kind === 'bot'
          ? [[t('Against the bot'), tally(summary.bot)]]
          : [
              [t('Against the bot'), tally(summary.bot)],
              [t('Online'), tally(summary.online)],
            ]
        : [];
  if (card?.kind === 'member' && family && family !== 'failed') {
    const all = memberRecord(family.games, card.id);
    rows.push([
      p.game,
      all.games === 0
        ? t('No finished games yet')
        : t('Won {won} of {games} · {rate}%', { ...all, rate: Math.round((all.won / all.games) * 100) }),
    ]);
    if (p.me) {
      const between = memberRecord(family.games, p.me, card.id);
      if (between.games > 0)
        rows.push([t('You'), t('You {you} · {name} {them}', { you: between.won, name: card.name, them: between.lost })]);
    }
  }
  const loading = card?.kind === 'member' ? family === null : stats === null;
  const failed = card?.kind === 'member' ? family === 'failed' : stats === 'failed';

  return (
    <Sheet visible={!!card} onClose={p.onClose} testID="player-sheet">
      {card && (
        <View style={styles.page}>
          <View style={styles.head}>
            <Text style={styles.animal}>{card.kind === 'bot' ? '🤖' : (card.avatar ?? ' ')}</Text>
            <View style={styles.grow}>
              <Text style={styles.name} testID="player-sheet-name">
                {card.kind === 'bot' ? t('Bot') : card.name}
              </Text>
              <Text style={styles.hint}>{p.game}</Text>
            </View>
          </View>
          {loading ? (
            <Text style={styles.hint}>{t('Loading…')}</Text>
          ) : failed ? (
            <Text style={styles.hint}>{t('The family’s games could not be loaded just now.')}</Text>
          ) : (
            rows.map(([label, value]) => (
              <View key={label} style={styles.row}>
                <Text style={styles.hint}>{label}</Text>
                <Text style={styles.value} testID={`player-sheet-${label}`}>
                  {value}
                </Text>
              </View>
            ))
          )}
          {card.kind !== 'member' && p.onStats && (
            <TextLink
              label={t('Stats')}
              icon="stats-chart-outline"
              testID="player-sheet-stats"
              onPress={() => {
                p.onClose();
                p.onStats?.();
              }}
            />
          )}
          {card.kind === 'you' && p.onProfile && (
            <TextLink
              label={t('Change your name and animal')}
              icon="person-circle-outline"
              testID="player-sheet-profile"
              onPress={() => {
                p.onClose();
                p.onProfile?.();
              }}
            />
          )}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  page: { gap: 12, paddingBottom: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  animal: { fontSize: 40 },
  grow: { flex: 1 },
  name: { fontFamily: fonts.heavy, fontSize: 22, color: colors.text },
  hint: { fontFamily: fonts.regular, fontSize: 14, color: colors.textMuted },
  value: { fontFamily: fonts.medium, fontSize: 16, color: colors.text },
  row: { backgroundColor: colors.surface, borderRadius: radius.md, padding: 12, gap: 2 },
});
