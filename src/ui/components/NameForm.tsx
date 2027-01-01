import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View, type KeyboardTypeOptions } from 'react-native';
import { cleanName } from '../../domain/names';
import type { ItemKind } from '../../domain/types';
import { KINDS } from '../labels';
import { useInventory } from '../state/InventoryProvider';
import { Button, Options } from './Button';
import { Field } from './Field';

type Props = {
  label: string;
  initial: string;
  submitLabel: string;
  cancelLabel: string;
  placeholder?: string;
  keyboardType?: KeyboardTypeOptions;
  onSubmit: (name: string) => void;
  onCancel: () => void;
  children?: ReactNode;
};

/** Le bouton d'enregistrement n'apparaît que si le nom est rempli. */
export function NameForm({ label, initial, submitLabel, cancelLabel, placeholder, keyboardType, onSubmit, onCancel, children }: Props) {
  const [text, setText] = useState(initial);
  const name = cleanName(text);
  const submit = () => {
    if (name) onSubmit(name);
  };
  return (
    <View style={styles.form}>
      <Field label={label} value={text} onChangeText={setText} placeholder={placeholder} keyboardType={keyboardType} autoFocus returnKeyType="done" submitBehavior="submit" onSubmitEditing={submit} />
      {children}
      <View style={styles.actions}>
        {!!name && <Button label={submitLabel} onPress={submit} />}
        <Button label="Annuler" variant="link" accessibilityLabel={cancelLabel} onPress={onCancel} />
      </View>
    </View>
  );
}

type ItemFormProps = { name: string; kind: ItemKind; onSubmit: (name: string, kind: ItemKind) => void; onCancel: () => void };

export function ItemForm({ name, kind: initialKind, onSubmit, onCancel }: ItemFormProps) {
  const [kind, setKind] = useState(initialKind);
  return (
    <NameForm label="Nom de l’objet" initial={name} submitLabel="Enregistrer" cancelLabel="Annuler la modification" onSubmit={(newName) => onSubmit(newName, kind)} onCancel={onCancel}>
      <Options about="Type d’objet" options={KINDS} value={kind} onChange={setKind} />
    </NameForm>
  );
}

type LoanFormProps = { item: string; borrower: string; onSubmit: (to: string) => void; onCancel: () => void };

/** Un nom déjà utilisé prête l’outil d’un seul appui. */
export function LoanForm({ item, borrower, onSubmit, onCancel }: LoanFormProps) {
  const inventory = useInventory();
  const [known, setKnown] = useState<readonly string[]>([]);
  useEffect(() => {
    // Sans ces noms, il reste à l’écrire.
    inventory.getBorrowers().then(setKnown, () => undefined);
  }, [inventory]);
  return (
    <NameForm label="À qui ?" placeholder="Mon voisin" initial={borrower} submitLabel="Prêter" cancelLabel="Annuler la saisie du prêt" onSubmit={onSubmit} onCancel={onCancel}>
      {known.length > 0 && (
        <View style={styles.actions}>
          {known.map((name) => (
            <Button key={name} label={name} variant="outline" accessibilityLabel={`Prêter à ${name} : ${item}`} onPress={() => onSubmit(name)} />
          ))}
        </View>
      )}
    </NameForm>
  );
}

const styles = StyleSheet.create({
  form: { gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
