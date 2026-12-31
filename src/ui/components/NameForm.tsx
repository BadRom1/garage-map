import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { capital } from '../labels';
import { Button } from './Button';
import { Field } from './Field';

type Props = {
  label: string;
  initial: string;
  submitLabel: string;
  cancelLabel: string;
  placeholder?: string;
  onSubmit: (name: string) => void;
  onCancel: () => void;
};

/** Le bouton d'enregistrement n'apparaît que si le nom est rempli. */
export function NameForm({ label, initial, submitLabel, cancelLabel, placeholder, onSubmit, onCancel }: Props) {
  const [text, setText] = useState(initial);
  const name = capital(text.trim());
  const submit = () => {
    if (name) onSubmit(name);
  };
  return (
    <View style={styles.form}>
      <Field label={label} value={text} onChangeText={setText} placeholder={placeholder} autoFocus returnKeyType="done" submitBehavior="submit" onSubmitEditing={submit} />
      <View style={styles.actions}>
        {!!name && <Button label={submitLabel} onPress={submit} />}
        <Button label="Annuler" variant="link" accessibilityLabel={cancelLabel} onPress={onCancel} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
