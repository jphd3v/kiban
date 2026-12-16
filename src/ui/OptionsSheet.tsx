import Ionicons from '@expo/vector-icons/Ionicons';
import { ComponentProps, ReactNode, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Checkbox, Segmented } from './Buttons';
import { Dimmed } from './Dimmed';
import { Language, LANGUAGES, t } from './i18n';
import { MenuFooter, MenuRow } from './Menu';
import { Sheet } from './Sheet';
import { colors, fonts, radius } from './theme';
import type { AppChoices } from './usePrefs';

/** The player's choices: the board and sound, play, the hints with the Coach, and language. */
export interface SettingsProps {
  choices: AppChoices;
}

interface Props extends SettingsProps {
  visible: boolean;
  onClose: () => void;
  /** The game on screen in a few words, as the main menu's Continue shows it. */
  summary?: string;
  finished?: boolean;
  /** New game: the main menu's setup for this kind of game, starting from its settings (Play online for an online game). */
  onSetup?: () => void;
  onOnline?: () => void;
  /** What resigning would mean (e.g. "Resign? Black will lose this game."), or null when there is no game to resign. */
  resignWarning: string | null;
  onResign: () => void;
  onSettings: () => void;
  onRules: () => void;
}

/**
 * The game's ☰ menu, from what keeps the game going down to what ends it: Keep playing, New game, Resign. Only
 * Resign loses anything, so only it asks first. Laid `over` the board in place of the ways to play.
 */
export function OptionsMenu(p: Omit<Props, 'visible'> & { visible?: boolean; over?: boolean }) {
  const [confirmResign, setConfirmResign] = useState(false);

  useEffect(() => {
    if (p.visible === false) setConfirmResign(false);
  }, [p.visible]);

  // While Resign asks, everything else in the sheet steps back, and a tap on it cancels.
  // Over the board, the dimmed rows would let the board show through them, so the question stands alone.
  const dim = (node: ReactNode, testID?: string) =>
    p.over && confirmResign ? null : (
      <Dimmed when={confirmResign} testID={testID} onTap={() => setConfirmResign(false)}>
        {node}
      </Dimmed>
    );

  return (
    <View style={[styles.body, p.over && styles.over]} testID={p.over ? 'options-menu' : undefined}>
      {dim(
        <MenuRow
          primary
          icon="play"
          title={p.finished ? t('View final board') : t('Keep playing')}
          detail={p.summary}
          chevron={false}
          testID="options-resume"
          onPress={p.onClose}
        />,
        'options-dimmed',
      )}

      {/* The setup asks before it replaces an unfinished game. */}
      {p.onSetup &&
        dim(
          <MenuRow
            icon="refresh"
            title={t('New game')}
            detail={t('Change the settings and start again')}
            testID="new-game"
            onPress={p.onSetup}
          />,
        )}

      {p.onOnline && dim(<MenuRow icon="globe-outline" title={t('Play online')} testID="options-online" onPress={p.onOnline} />)}

      {p.resignWarning !== null &&
        (confirmResign ? (
          <View style={styles.confirm} testID="resign-confirm">
            <Text style={styles.confirmText}>{p.resignWarning}</Text>
            <View style={styles.confirmRow}>
              <Button label={t('Keep playing')} testID="resign-cancel" flex onPress={() => setConfirmResign(false)} />
              <Button label={t('Resign')} icon="flag" variant="primary" testID="resign-yes" flex onPress={p.onResign} />
            </View>
          </View>
        ) : (
          dim(
            <MenuRow
              icon="flag-outline"
              title={t('Resign')}
              detail={t('End this game as a loss')}
              chevron={false}
              testID="resign"
              onPress={() => setConfirmResign(true)}
            />,
          )
        ))}

      {/* Over the board, Rules and Settings stand at the foot of the screen instead. */}
      {!p.over &&
        dim(
          <View style={styles.footer}>
            <MenuFooter onRules={p.onRules} onSettings={p.onSettings} testIDs={{ rules: 'help', settings: 'options-settings' }} />
          </View>,
        )}
    </View>
  );
}

/** A titled card of the Settings page. */
export function Section({ icon, title, children }: { icon: ComponentProps<typeof Ionicons>['name']; title: string; children: ReactNode }) {
  return (
    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        <Ionicons name={icon} size={18} color={colors.accent} />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

/** The app's own switches, which every game follows: sound and vibration. */
export function SoundRows({ choices }: SettingsProps) {
  return (
    <>
      <Checkbox label={t('Sound')} checked={choices.sound.value} testID="sound" onChange={choices.sound.set} />
      <Checkbox label={t('Vibration')} checked={choices.vibration.value} testID="vibration" onChange={choices.vibration.set} />
    </>
  );
}

/** The main menu's Settings page as a sheet, opened from a game's Settings button or its ☰ menu. `children` are the game's sections. */
export function GuideSheet(p: SettingsProps & { visible: boolean; onClose: () => void; app?: ReactNode; children?: ReactNode }) {
  return (
    <Sheet visible={p.visible} title={t('Settings')} onClose={p.onClose} testID="guide-sheet">
      <View style={styles.body}>
        <SettingsPage choices={p.choices} app={p.app}>
          {p.children}
        </SettingsPage>
      </View>
    </Sheet>
  );
}

/**
 * Where the app opens: the main menu, or straight into one of the games (only with several), one choice per
 * line; and each game's icon for the home screen, a small button per game, or a whole one for a single game.
 */
export function OpenAtSection(p: {
  value: string;
  games: readonly { id: string; name: string }[];
  onChange: (place: string) => void;
  /** Present when the launcher can pin a game's icon to the home screen. */
  onAddShortcut?: (game: string) => void;
}) {
  const { onAddShortcut } = p;
  const several = p.games.length > 1;
  const addLabel = (g: { name: string }) => t('Add {game} to the home screen', { game: t(g.name) });
  return (
    <>
      {several && (
        <Section icon="open-outline" title={t('Open at')}>
          <Segmented<string>
            stacked
            value={p.value}
            onChange={p.onChange}
            options={[
              { value: 'menu', label: t('Main menu'), testID: 'open-at-menu' },
              ...p.games.map((g) => ({ value: g.id, label: t(g.name), testID: `open-at-${g.id}` })),
            ]}
          />
        </Section>
      )}
      {onAddShortcut && (
        <Section icon="add-circle-outline" title={t('Home screen')}>
          {several ? (
            <View style={styles.chips}>
              {p.games.map((g) => (
                <Pressable
                  key={g.id}
                  testID={`add-shortcut-${g.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={addLabel(g)}
                  onPress={() => onAddShortcut(g.id)}
                  style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
                >
                  <Ionicons name="add" size={18} color={colors.accent} />
                  <Text style={styles.chipText}>{t(g.name)}</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            p.games.map((g) => (
              <Button
                key={g.id}
                label={addLabel(g)}
                icon="add-circle-outline"
                testID={`add-shortcut-${g.id}`}
                onPress={() => onAddShortcut(g.id)}
              />
            ))
          )}
        </Section>
      )}
    </>
  );
}

/** The Settings page: each game's sections (`children`), the shell's (`app`), then the app's language. */
export function SettingsPage(p: SettingsProps & { app?: ReactNode; children?: ReactNode }) {
  const { choices } = p;
  return (
    <>
      {p.children}
      {p.app}
      <LanguageSection choices={choices} />
    </>
  );
}

/** The app's language: the phone's, or one chosen here. */
export function LanguageSection({ choices }: SettingsProps) {
  return (
    <Section icon="language-outline" title={t('Language')}>
      <Checkbox
        label={t('Use the phone’s language')}
        checked={choices.language.followPhone}
        testID="opt-lang-phone"
        onChange={(on) => choices.language.set(on ? null : choices.language.value)}
      />
      <Segmented<Language>
        value={choices.language.value}
        onChange={choices.language.set}
        options={LANGUAGES.map((l) => ({ value: l.value, label: l.label, testID: `opt-lang-${l.value}` }))}
      />
    </Section>
  );
}

const styles = StyleSheet.create({
  body: { gap: 14 },
  over: { gap: 10, paddingHorizontal: 12 },
  footer: { marginTop: 6 },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 14,
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  sectionTitle: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.accent,
    letterSpacing: 0.4,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 40,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
  },
  chipText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  pressed: { opacity: 0.7 },
  confirm: { gap: 10, padding: 12, borderRadius: radius.md, backgroundColor: colors.surfaceRaised },
  confirmText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text, textAlign: 'center' },
  confirmRow: { flexDirection: 'row', gap: 10 },
});
