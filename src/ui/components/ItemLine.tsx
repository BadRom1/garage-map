import { Pressable, StyleSheet, View } from 'react-native';
import type { Item, ItemKind, Stock } from '../../domain/types';
import { itemStatus, STOCKS } from '../labels';
import { colors } from '../theme';
import { Button, Options, ripple } from './Button';
import { Icon } from './Icon';
import { ItemForm } from './NameForm';
import { blockEdge } from './Rows';
import { Txt } from './Txt';

const WHEREABOUTS = [
  { value: false, label: 'À sa place' },
  { value: true, label: 'Sorti' },
];

type Props = {
  item: Item;
  open: boolean;
  renaming: boolean;
  first: boolean;
  last: boolean;
  onToggle: () => void;
  onStock: (stock: Stock) => void;
  onOut: (isOut: boolean) => void;
  onMove: () => void;
  onStartRename: () => void;
  onRename: (name: string, kind: ItemKind) => void;
  onCancelRename: () => void;
  onRemove: () => void;
};

export function ItemLine({ item, open, renaming, first, last, ...on }: Props) {
  return (
    <View style={blockEdge(first, last)}>
      <Pressable onPress={on.onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} android_ripple={ripple} style={[styles.row, open && styles.open]}>
        <View style={styles.text}>
          <Txt weight="semibold">{item.name}</Txt>
          <Txt size={14} color={colors.muted}>
            {itemStatus(item)}
          </Txt>
        </View>
        <Icon name={open ? 'up' : 'down'} size={18} />
      </Pressable>
      {open && (
        <View style={styles.details}>
          {renaming ? (
            <ItemForm name={item.name} kind={item.kind} onSubmit={on.onRename} onCancel={on.onCancelRename} />
          ) : (
            <>
              {item.kind === 'tool' ? (
                <Options about={item.name} options={WHEREABOUTS} value={item.isOut} onChange={on.onOut} />
              ) : (
                <Options about={item.name} options={STOCKS} value={item.stock} onChange={on.onStock} />
              )}
              <View style={styles.actions}>
                <Button label="Ranger ailleurs" variant="link" accessibilityLabel={`Ranger ailleurs : ${item.name}`} onPress={on.onMove} />
                <Button label="Modifier" variant="link" accessibilityLabel={`Modifier : ${item.name}`} onPress={on.onStartRename} />
                <Button label="Supprimer" variant="link" accessibilityLabel={`Supprimer : ${item.name}`} onPress={on.onRemove} />
              </View>
            </>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: colors.white },
  open: { backgroundColor: colors.highlight },
  text: { flex: 1 },
  details: { gap: 10, paddingHorizontal: 14, paddingTop: 4, paddingBottom: 14, backgroundColor: colors.highlight },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 },
});
