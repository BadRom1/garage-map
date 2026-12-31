import type { ComponentRef, Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { colors, fonts } from '../theme';
import { Txt } from './Txt';

type Props = Omit<TextInputProps, 'ref'> & { label: string; error?: string | null; ref?: Ref<ComponentRef<typeof TextInput>> };

export function Field({ label, error, style, ...props }: Props) {
  return (
    <View style={styles.field}>
      <Txt weight="semibold">{label}</Txt>
      <TextInput
        autoComplete="off"
        placeholderTextColor={colors.mutedOnWhite}
        {...props}
        accessibilityLabel={error ? `${label}. ${error}` : label}
        style={[styles.input, !!error && styles.invalid, style]}
      />
      {!!error && (
        <Txt size={15} color={colors.danger} accessibilityLiveRegion="polite">
          {error}
        </Txt>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  input: {
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 2,
    borderColor: colors.teal,
    borderRadius: 10,
    backgroundColor: colors.white,
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 18,
  },
  invalid: { borderColor: colors.danger },
});
