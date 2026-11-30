import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { AVATARS } from '../avatars';
import { Button } from '../Buttons';
import { t } from '../i18n';
import { colors } from '../theme';
import { styles } from './styles';

const PREVIEW = 12;

/** The animals a player can pick as avatar, and a choice of none: an empty disc on their card. */
export function AvatarChoice(p: {
  avatar: string | null;
  onChoose: (a: string | null) => void;
  testID: string;
  taken?: readonly string[];
  disabled?: boolean;
}) {
  // Two rows of free animals are shown at first, the chosen one leading; the rest of the list opens on request.
  const [open, setOpen] = useState(false);
  const [warned, setWarned] = useState<string | null>(null);
  const reservedFor = (a: string) => a !== p.avatar && !!p.taken?.includes(a);
  const choose = (a: string | null) => {
    setWarned(null);
    setOpen(false);
    p.onChoose(a);
  };
  const preview = [...(p.avatar ? [p.avatar] : []), ...AVATARS.filter((a) => a !== p.avatar && !reservedFor(a))].slice(0, PREVIEW - 1);
  const shown: (string | null)[] = open ? [...AVATARS] : preview;
  const option = (a: string | null) => {
    const chosen = a === p.avatar;
    const reserved = !!a && reservedFor(a);
    const id = a ? String(AVATARS.indexOf(a as (typeof AVATARS)[number])) : 'none';
    return (
      <Pressable
        key={id}
        testID={`${p.testID}-${id}`}
        accessibilityRole="radio"
        disabled={p.disabled || undefined}
        accessibilityState={{ checked: chosen, disabled: p.disabled || reserved }}
        accessibilityLabel={reserved ? t('{animal}, already chosen', { animal: a! }) : (a ?? t('No animal'))}
        onPress={() => (reserved ? setWarned(a) : choose(a))}
        style={({ pressed }) => [
          styles.avatarOption,
          chosen && styles.avatarOptionChosen,
          !!a && warned === a && styles.avatarOptionWarned,
          pressed && styles.pressed,
        ]}
      >
        {a ? <Text style={[styles.avatarOptionText, reserved && styles.avatarReservedText]}>{a}</Text> : <View style={styles.avatarNone} />}
        {reserved && <Ionicons name="lock-closed" size={12} color={colors.textMuted} style={styles.avatarLock} />}
      </Pressable>
    );
  };
  return (
    <View style={styles.avatarChoice}>
      <View style={styles.avatarGrid} accessibilityRole="radiogroup">
        {open && option(null)}
        {!open && p.avatar === null && option(null)}
        {shown.map((a) => a && option(a))}
        {!open && p.avatar !== null && option(null)}
      </View>
      {open && warned && (
        <Text style={styles.error} testID={`${p.testID}-warning`}>
          {t('{animal} already belongs to someone in the family. Choose another.', { animal: warned })}
        </Text>
      )}
      <Button
        label={open ? t('Show fewer animals') : t('Show all {n} animals', { n: AVATARS.length })}
        icon={open ? 'chevron-up' : 'chevron-down'}
        variant="secondary"
        testID={`${p.testID}-toggle`}
        onPress={() => {
          setWarned(null);
          setOpen(!open);
        }}
      />
    </View>
  );
}

export function FamilyCodeInput(p: { value: string; onChange: (code: string) => void; testID: string }) {
  return (
    <TextInput
      style={styles.nameInput}
      value={p.value}
      onChangeText={p.onChange}
      placeholder={t('Family code')}
      placeholderTextColor={colors.textMuted}
      autoCapitalize="none"
      autoCorrect={false}
      accessibilityLabel={t('Family code')}
      testID={p.testID}
    />
  );
}
