// Alert.alert() does nothing in a browser, so "Delete account?" would never be asked. This draws it.
import { useSyncExternalStore } from 'react';
import { Modal, StyleSheet, View, type AlertButton } from 'react-native';

import { colors, radius, space } from '@/theme';

import { Button } from './button';
import { Text } from './text';

type Shown = { title: string; message?: string; buttons: AlertButton[] };

let queue: Shown[] = [];
const listeners = new Set<() => void>();
function change(next: Shown[]) {
  queue = next;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[]) {
    change([...queue, { title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }] }]);
  },
};

function answer(button?: AlertButton) {
  change(queue.slice(1));
  button?.onPress?.();
}

/** Once, at the root of the app. */
export function AlertHost() {
  const shown = useSyncExternalStore(
    subscribe,
    () => queue[0],
    () => undefined,
  );
  if (!shown) return null;
  const cancel = shown.buttons.find((b) => b.style === 'cancel');
  return (
    <Modal transparent visible onRequestClose={() => answer(cancel)}>
      <View style={styles.shade}>
        <View
          style={styles.box}
          role="alertdialog"
          aria-label={shown.title}
          aria-describedby={shown.message ? 'alert-message' : undefined}
        >
          <Text variant="heading" accessibilityRole="header">
            {shown.title}
          </Text>
          {shown.message ? (
            <Text variant="body" nativeID="alert-message">
              {shown.message}
            </Text>
          ) : null}
          {shown.buttons.map((b) => (
            <Button
              key={b.text}
              label={b.text ?? 'OK'}
              variant={b.style === 'destructive' ? 'danger' : 'quiet'}
              onPress={() => answer(b)}
              fullWidth
            />
          ))}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  shade: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.xl,
    backgroundColor: `${colors.ink}80`,
  },
  box: {
    width: '100%',
    maxWidth: 360,
    gap: space.m,
    padding: space.xl,
    borderRadius: radius.photo,
    backgroundColor: colors.white,
  },
});
