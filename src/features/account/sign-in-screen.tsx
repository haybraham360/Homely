// Sign in: a sheet over whatever the person was doing (docs/07). Email, then the 6-digit code,
// then a first name if the account has none, then back where they were.
// Apple and Google sign-in join this sheet once the owner has set them up (PROGRESS.md).
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';

import { space } from '@/theme';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { IconButton } from '@/ui/icon-button';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { cancelSignIn, finishSignIn } from './after-sign-in';
import { fetchFirstName, saveFirstName, sendCode, verifyCode } from './api';
import {
  checkCode,
  checkEmail,
  checkFirstName,
  FIRST_NAME_MAX,
  resendWait,
  signInErrorCode,
  signInWords,
} from './sign-in';

type Step =
  | { step: 'email' }
  | { step: 'code'; email: string; sentAt: number }
  | { step: 'name'; userId: string };

function wordsFor(error: unknown): string | undefined {
  return error ? signInWords(signInErrorCode(error)) : undefined;
}

export function SignInScreen() {
  const [step, setStep] = useState<Step>({ step: 'email' });
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [checkError, setCheckError] = useState<string | undefined>();
  const [now, setNow] = useState(() => Date.now());

  // Sign-in must answer even offline, with words, rather than wait silently.
  const send = useMutation({
    mutationFn: (address: string) => sendCode(address),
    networkMode: 'always',
    onSuccess: (_data, address) => {
      const sentAt = Date.now();
      setNow(sentAt);
      setCode('');
      setStep({ step: 'code', email: address, sentAt });
    },
  });
  const verify = useMutation({
    mutationFn: async (input: { email: string; code: string }) => {
      const userId = await verifyCode(input.email, input.code);
      return { userId, firstName: await fetchFirstName(userId) };
    },
    networkMode: 'always',
    onSuccess: ({ userId, firstName }) => {
      if (firstName.trim()) finishSignIn();
      else setStep({ step: 'name', userId });
    },
  });
  const save = useMutation({
    mutationFn: (input: { userId: string; firstName: string }) =>
      saveFirstName(input.userId, input.firstName),
    networkMode: 'always',
    onSuccess: () => finishSignIn(),
  });

  const sentAt = step.step === 'code' ? step.sentAt : null;
  const wait = resendWait(sentAt, now);
  // Ticks once a second until another code may be sent.
  useEffect(() => {
    if (sentAt === null) return;
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (resendWait(sentAt, time) === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [sentAt]);

  function sendTo(text: string) {
    const checked = checkEmail(text);
    setCheckError(checked.ok ? undefined : checked.error);
    if (checked.ok) send.mutate(checked.value);
  }

  function signIn(address: string) {
    const checked = checkCode(code);
    setCheckError(checked.ok ? undefined : checked.error);
    if (checked.ok) verify.mutate({ email: address, code: checked.value });
  }

  function saveName(userId: string) {
    const checked = checkFirstName(name);
    setCheckError(checked.ok ? undefined : checked.error);
    if (checked.ok) save.mutate({ userId, firstName: checked.value });
  }

  function startAgain() {
    send.reset();
    verify.reset();
    setCheckError(undefined);
    setStep({ step: 'email' });
  }

  const close = <IconButton icon="x" label="Close" onPress={cancelSignIn} />;

  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Screen title="Sign in" header={<View style={styles.header}>{close}</View>}>
        {step.step === 'email' ? (
          <>
            <Text variant="body" color="soft">
              We&apos;ll email you a 6-digit code. No password needed.
            </Text>
            <Field
              label="Email"
              value={email}
              onChangeText={(text) => {
                setEmail(text);
                setCheckError(undefined);
                send.reset();
              }}
              error={checkError ?? wordsFor(send.error)}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="send"
              onSubmitEditing={() => sendTo(email)}
            />
            <Button
              label="Email me a code"
              loading={send.isPending}
              onPress={() => sendTo(email)}
              fullWidth
            />
          </>
        ) : null}

        {step.step === 'code' ? (
          <>
            <Text variant="heading" accessibilityRole="header">
              Check your email
            </Text>
            <Text variant="body" color="soft">
              We sent a 6-digit code to {step.email}. It works for 10 minutes.
            </Text>
            <Field
              label="Code"
              value={code}
              onChangeText={(text) => {
                setCode(text);
                setCheckError(undefined);
                verify.reset();
              }}
              error={checkError ?? wordsFor(verify.error) ?? wordsFor(send.error)}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={7}
              returnKeyType="done"
              onSubmitEditing={() => signIn(step.email)}
            />
            <Button
              label="Sign in"
              loading={verify.isPending}
              onPress={() => signIn(step.email)}
              fullWidth
            />
            <Button
              label={wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
              variant="quiet"
              disabled={wait > 0}
              loading={send.isPending}
              onPress={() => {
                verify.reset();
                setCheckError(undefined);
                send.mutate(step.email);
              }}
              fullWidth
            />
            <Button label="Use a different email" variant="quiet" onPress={startAgain} fullWidth />
          </>
        ) : null}

        {step.step === 'name' ? (
          <>
            <Text variant="heading" accessibilityRole="header">
              What&apos;s your first name?
            </Text>
            <Text variant="body" color="soft">
              Hosts see your first name when you book or message them.
            </Text>
            <Field
              label="First name"
              value={name}
              onChangeText={(text) => {
                setName(text);
                setCheckError(undefined);
                save.reset();
              }}
              error={checkError ?? wordsFor(save.error)}
              autoComplete="given-name"
              textContentType="givenName"
              maxLength={FIRST_NAME_MAX}
              returnKeyType="done"
              onSubmitEditing={() => saveName(step.userId)}
            />
            <Button
              label="Continue"
              loading={save.isPending}
              onPress={() => saveName(step.userId)}
              fullWidth
            />
          </>
        ) : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: -space.m },
});
