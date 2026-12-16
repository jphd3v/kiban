import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, IconButton, Segmented } from './Buttons';
import { invitationsText, yourMoveText } from './familyText';
import { t } from './i18n';
import { MenuRow } from './Menu';
import { OwnBotCard } from './OwnBotCard';
import { colors, fonts, radius } from './theme';

/**
 * The ways to play a game of two seats, over its board: the bot (with the choice of side), this device, and
 * Play online. A game has no menu page of its own: with no game going, or after New game, these lie over the
 * dimmed board. `game` heads the test IDs.
 */
export function GameChoices<S extends string>(p: {
  game: string;
  /** The seats to choose from against the bot, the one that moves first first, with their translated labels. */
  sides: readonly [{ value: S; label: string }, { value: S; label: string }];
  /** Who moves first, translated ("White plays first."). */
  firstHint: string;
  /** The side the player last chose against the bot, which the bot's row offers again. */
  you: S;
  onStart: (opponent: 'bot' | 'human', you: S, level?: number) => void;
  /** Present when the bot has levels, 1 to `count`: the one the row opens on. */
  levels?: { count: number; value: number };
  /** Starting would end an unfinished game on this phone, so it asks first. */
  replacing: boolean;
  /** Back to the game under the choices; absent when there is none to go back to. */
  onKeepPlaying?: () => void;
  onAgain?: () => void;
  /** Present when the game can learn to play like the player: the choice of that bot against the bot. */
  own?: {
    on: boolean;
    onChange: (on: boolean) => void;
    options: { steady: boolean; paced: boolean };
    onOptions: (options: { steady: boolean; paced: boolean }) => void;
    count: () => { decisions: number; games: number; total: number };
  };
  /** Present when the build has a server to play on. */
  online?: { yourMove: number; invitations: number; onOpen: () => void };
}) {
  const [step, setStep] = useState<'home' | 'bot'>('home');
  const [you, setYou] = useState<S>(p.you);
  const [level, setLevel] = useState(p.levels?.value);
  const learned = useMemo(() => (step === 'bot' && p.own ? p.own.count() : { decisions: 0, games: 0, total: 0 }), [step, p.own]);
  const [pending, setPending] = useState<{ opponent: 'bot' | 'human'; you: S; level?: number } | null>(null);
  const label = (s: S) => p.sides.find((side) => side.value === s)?.label ?? '';
  const start = (opponent: 'bot' | 'human', side: S, at?: number) =>
    p.replacing ? setPending({ opponent, you: side, level: at }) : p.onStart(opponent, side, at);

  if (pending)
    return (
      <View style={styles.panel} testID={`${p.game}-replace-confirm`}>
        <Text style={styles.text}>{t('Your current game will be lost.')}</Text>
        <View style={styles.pair}>
          <Button
            label={t('Keep playing')}
            testID={`${p.game}-keep`}
            flex
            onPress={() => (p.onKeepPlaying ? p.onKeepPlaying() : setPending(null))}
          />
          <Button
            label={t('Start')}
            variant="primary"
            testID={`${p.game}-discard`}
            flex
            onPress={() => p.onStart(pending.opponent, pending.you, pending.level)}
          />
        </View>
      </View>
    );

  if (step === 'bot')
    return (
      <View style={styles.panel}>
        <View style={styles.header}>
          <IconButton label={t('Back')} icon="arrow-back" testID={`${p.game}-back`} size={44} onPress={() => setStep('home')} />
          <Text style={styles.title}>{t('Play the bot')}</Text>
        </View>
        <Segmented<S> value={you} onChange={setYou} options={p.sides.map((s) => ({ ...s, testID: `${p.game}-you-${s.value}` }))} />
        <Text style={styles.hint}>{p.firstHint}</Text>
        {p.levels && !p.own?.on && (
          <View style={styles.levels}>
            <Text style={styles.label}>{t('Level {n} of {max}', { n: level ?? p.levels.value, max: p.levels.count })}</Text>
            <Segmented<number>
              value={level ?? p.levels.value}
              onChange={setLevel}
              options={Array.from({ length: p.levels.count }, (_, i) => ({
                value: i + 1,
                label: String(i + 1),
                testID: `${p.game}-level-${i + 1}`,
              }))}
            />
            <View style={styles.ends}>
              <Text style={styles.hint}>{t('Easier')}</Text>
              <Text style={styles.hint}>{t('Harder')}</Text>
            </View>
          </View>
        )}
        {p.own && (
          <OwnBotCard
            on={p.own.on}
            onChange={p.own.onChange}
            options={p.own.options}
            onOptions={(o) => p.own?.onOptions({ steady: o.steady, paced: o.paced ?? true })}
            learned={learned}
            about={t(
              'When a game starts, it works out your style from your saved games against the bot, then plays like you. It plays soundly from the start and becomes more like you over your first ten or so games; with few games it plays much like the regular bot. It stores nothing and sends nothing. It is optional: untick it at any time, and your games stay.',
            )}
          />
        )}
        <Button label={t('Start')} icon="play" variant="primary" testID={`${p.game}-start`} onPress={() => start('bot', you, level)} />
      </View>
    );

  return (
    <View style={styles.rows}>
      {p.onAgain && (
        <MenuRow primary icon="refresh" title={t('Play again')} chevron={false} testID={`${p.game}-again`} onPress={p.onAgain} />
      )}
      {p.onKeepPlaying && (
        <MenuRow icon="play" title={t('Keep playing')} chevron={false} testID={`${p.game}-resume`} onPress={p.onKeepPlaying} />
      )}
      <MenuRow
        primary={!p.onAgain}
        icon="hardware-chip-outline"
        title={t('Play the bot')}
        detail={label(you)}
        testID={`${p.game}-play-bot`}
        onPress={() => setStep('bot')}
      />
      <MenuRow
        icon="people-outline"
        title={t('Play on this device')}
        detail={t('Two players, face to face')}
        testID={`${p.game}-play-human`}
        onPress={() => start('human', p.sides[0].value)}
      />
      {p.online && (
        <MenuRow
          icon="globe-outline"
          title={t('Play online')}
          detail={t('Play others on their own phones')}
          testID={`${p.game}-play-online`}
          badge={{
            count: p.online.yourMove + p.online.invitations,
            label: [p.online.yourMove && yourMoveText(p.online.yourMove), p.online.invitations && invitationsText(p.online.invitations)]
              .filter(Boolean)
              .join(', '),
          }}
          onPress={p.online.onOpen}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  rows: { gap: 10, paddingHorizontal: 12 },
  panel: {
    marginHorizontal: 12,
    padding: 16,
    gap: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontFamily: fonts.heavy, fontSize: 22, color: colors.text },
  hint: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.textMuted },
  text: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: colors.text },
  pair: { flexDirection: 'row', gap: 10 },
  levels: { gap: 8 },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  label: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
});
