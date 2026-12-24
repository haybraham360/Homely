// Buttons that leave the app: support on WhatsApp, terms and privacy. Each draws nothing until its
// address is set (src/lib/links.ts).
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { getLinks, supportLink } from '@/lib/links';
import { space } from '@/theme';

import { Button } from './button';
import { Notice } from './notice';

function useOpen() {
  const [problem, setProblem] = useState<string | null>(null);
  const open = (url: string, otherwise: string) => {
    setProblem(null);
    Linking.openURL(url).catch(() => setProblem(otherwise));
  };
  return { problem, open };
}

export function SupportButton({ bookingCode }: { bookingCode?: string }) {
  const { problem, open } = useOpen();
  const { whatsApp } = getLinks();
  if (!whatsApp) return null;
  return (
    <View style={styles.group}>
      <Button
        label="Contact support"
        icon="message-circle"
        variant="quiet"
        hint="Opens WhatsApp"
        onPress={() =>
          open(
            supportLink(whatsApp, bookingCode),
            `We couldn't open WhatsApp. Our number is +${whatsApp.split('/').at(-1)}.`,
          )
        }
      />
      {problem ? <Notice tone="error" messages={problem} selectable /> : null}
    </View>
  );
}

export function LegalLinks({ only }: { only?: 'terms' }) {
  const { problem, open } = useOpen();
  const { terms, privacy } = getLinks();
  const pages = [
    { label: 'Terms', url: terms },
    { label: 'Privacy policy', url: only ? null : privacy },
  ].filter((p): p is { label: string; url: string } => p.url !== null);
  if (pages.length === 0) return null;
  return (
    <View style={styles.group}>
      {pages.map((p) => (
        <Button
          key={p.label}
          label={p.label}
          icon="external-link"
          variant="quiet"
          hint="Opens your browser"
          onPress={() => open(p.url, `We couldn't open your browser. The page is ${p.url}`)}
        />
      ))}
      {problem ? <Notice tone="error" messages={problem} selectable /> : null}
    </View>
  );
}

const styles = StyleSheet.create({ group: { gap: space.s, alignItems: 'flex-start' } });
