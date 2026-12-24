// Report a stay or a chat with a reason (docs/09). Operators see it; the other person doesn't.
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { minTouch, space } from '@/theme';
import { Alert } from '@/ui/alert';
import { EditorSheet } from '@/ui/editor-sheet';
import { Field } from '@/ui/field';
import { Icon } from '@/ui/icon';
import { Notice } from '@/ui/notice';
import { Text } from '@/ui/text';

import { sendReport, type ReportTarget } from './api';
import { REPORT_DETAILS_MAX, REPORT_REASONS, reportText, type ReportReason } from './present';

type Props = {
  visible: boolean;
  onClose: () => void;
  userId: string;
  target: ReportTarget;
  title: string;
};

export function ReportSheet({ visible, onClose, userId, target, title }: Props) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const report = useMutation({
    networkMode: 'always',
    mutationFn: (chosen: ReportReason) => sendReport(userId, target, reportText(chosen, details)),
    onSuccess: () => {
      setReason(null);
      setDetails('');
      onClose();
      Alert.alert('Report sent', 'We aim to look at it within 24 hours.');
    },
  });
  return (
    <EditorSheet
      visible={visible}
      onClose={onClose}
      title={title}
      description="Only the Homely team sees this. If you are in danger, call 112."
      primaryLabel="Send report"
      primaryDisabled={reason === null}
      primaryLoading={report.isPending}
      onPrimary={() => {
        if (reason) report.mutate(reason);
      }}
    >
      <Text variant="heading" accessibilityRole="header">
        What is wrong?
      </Text>
      <View accessibilityRole="radiogroup">
        {REPORT_REASONS.map(({ value, label }) => (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: reason === value }}
            aria-checked={reason === value}
            onPress={() => setReason(value)}
            style={styles.choice}
          >
            <Icon name={reason === value ? 'check-circle' : 'circle'} color="indigo" />
            <Text variant={reason === value ? 'bodyStrong' : 'body'} style={styles.fill}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      <Field
        label="Details (optional)"
        value={details}
        onChangeText={setDetails}
        maxLength={REPORT_DETAILS_MAX}
        multiline
      />
      {report.error ? (
        <Notice
          tone="error"
          messages={
            report.error.message === 'too_many'
              ? 'You sent many reports today. Try again tomorrow.'
              : "We couldn't send your report. Check your connection and try again."
          }
        />
      ) : null}
    </EditorSheet>
  );
}

const styles = StyleSheet.create({
  choice: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: minTouch },
  fill: { flex: 1 },
});
