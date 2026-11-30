import { useEffect, useRef } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { t } from '../../ui/i18n';
import { colors, radius } from '../../ui/theme';
import type { HubProps } from './hub/types';
import { styles } from '../../ui/hub/styles';
import { MenuRow } from '../../ui/Menu';
import { gameSummary } from './gameText';
import { yourMoveCount } from './onlineMatch';
import { yourMoveText } from '../../ui/familyText';
import { Setup } from './hub/Setup';

/**
 * The ways to play Go, over its dimmed board: Keep playing, the bot, this device and Play online, and the
 * setup of a game against the bot or face to face in their place.
 */
export function GoChoices(
  p: HubProps & {
    view: 'home' | 'ai' | 'human';
    onView: (v: 'home' | 'ai' | 'human') => void;
    /** Play online: the shell's Online page, at Go. */
    onOnline: () => void;
  },
) {
  const c = p.current;
  // The "your move" count is only as fresh as the lobby, which nothing else refreshes while the choices show.
  const refresh = useRef(p.online?.onRefresh);
  refresh.current = p.online?.onRefresh;
  const online = !!p.online;
  useEffect(() => {
    if (!online) return;
    void refresh.current?.();
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refresh.current?.();
    });
    return () => app.remove();
  }, [online]);
  const yourMove = p.online ? yourMoveCount(p.online.state.games, p.online.state.me?.id) : 0;

  if (p.view !== 'home')
    return (
      <View style={[own.panel, own.setup]}>
        <Setup key={`${p.view}-${p.levelAsked}-${p.profile.ratingSince ?? ''}`} {...p} opponent={p.view} onBack={() => p.onView('home')} />
      </View>
    );

  return (
    <View style={own.rows}>
      {p.onResume && (
        <MenuRow
          icon="play"
          title={t('Keep playing')}
          detail={c ? gameSummary(c.size, c.opponent, c.moves, c.against) : undefined}
          chevron={false}
          testID="hub-resume"
          onPress={p.onResume}
        />
      )}
      {p.netBot ? (
        <MenuRow
          primary
          icon="hardware-chip-outline"
          title={t('Play the bot')}
          detail={t('Practise against the computer')}
          testID="hub-play-bot"
          onPress={() => p.onView('ai')}
        />
      ) : (
        <Text style={[styles.hint, own.noBot]} testID="hub-no-bot">
          {t('The bot can’t run on this phone.')}
        </Text>
      )}
      <MenuRow
        icon="people-outline"
        title={t('Play on this device')}
        detail={t('Two players, face to face')}
        testID="hub-play-human"
        onPress={() => p.onView('human')}
      />
      <MenuRow
        icon="globe-outline"
        title={t('Play online')}
        detail={t('Play others on their own phones')}
        testID="hub-play-online"
        badge={{ count: yourMove, label: yourMoveText(yourMove) }}
        onPress={p.onOnline}
      />
    </View>
  );
}

const own = StyleSheet.create({
  rows: { gap: 10, paddingHorizontal: 12 },
  noBot: { paddingHorizontal: 4 },
  // A setup takes the height over the board, so its Start stays at the foot.
  setup: { flex: 1 },
  panel: {
    marginHorizontal: 12,
    padding: 16,
    gap: 16,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
