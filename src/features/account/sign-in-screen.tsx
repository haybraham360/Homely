// Sign in: a sheet over whatever the person was doing (docs/07). Email, then the 6-digit code,
// then a first name if the account has none, then back where they were.
// Apple and Google sign-in join this sheet once the owner has set them up (PROGRESS.md).
import { useMutation } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native';

import { getEnv } from '@/lib/env';
import { isOnlineDemo } from '@/lib/online-demo';
import { space } from '@/theme';
import { Button } from '@/ui/button';
import { Field } from '@/ui/field';
import { IconButton } from '@/ui/icon-button';
import { Notice } from '@/ui/notice';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';
import { useAnnounce } from '@/ui/use-announce';

import { cancelSignIn, finishSignIn, settleSignIn } from './after-sign-in';
import {
  fetchFirstName,
  saveFirstName,
  sendCode,
  signInAsGuest,
  signInWithPassword,
  verifyCode,
} from './api';
import { useSession } from './session';
import {
  checkCode,
  checkEmail,
  checkFirstName,
  checkPassword,
  FIRST_NAME_MAX,
  guestWords,
  isReviewEmail,
  passwordWords,
  resendWait,
  signInErrorCode,
  signInWords,
  testInbox,
} from './sign-in';

type Step =
  | { step: 'email' }
  | { step: 'code'; email: string; sentAt: number }
  | { step: 'password'; email: string }
  | { step: 'name'; userId: string };

function wordsFor(error: unknown): string | undefined {
  return error ? signInWords(signInErrorCode(error)) : undefined;
}

export function SignInScreen() {
  const [step, setStep] = useState<Step>({ step: 'email' });
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [checkError, setCheckError] = useState<string | undefined>();
  const [now, setNow] = useState(() => Date.now());
  const inbox = testInbox(getEnv().EXPO_PUBLIC_SUPABASE_URL);
  const signedIn = useSession().session !== null;

  // However the sheet closes (swipe down, Android back), finish or drop what the person started.
  const signedInNow = useRef(signedIn);
  useEffect(() => {
    signedInNow.current = signedIn;
  }, [signedIn]);
  useEffect(() => () => settleSignIn(signedInNow.current), []);

  // Sign-in must answer even offline, with words, rather than wait silently.
  // What happens after each call is passed to mutate(), so nothing runs once the sheet is closed.
  const send = useMutation({
    mutationFn: (address: string) => sendCode(address),
    networkMode: 'always',
  });
  const verify = useMutation({
    mutationFn: async (
      input: { email: string; code: string } | { email: string; password: string },
    ) => {
      const userId =
        'code' in input
          ? await verifyCode(input.email, input.code)
          : await signInWithPassword(input.email, input.password);
      // Signed in from here. If the name can't be read, don't ask for it again now:
      // the person can add it from Account.
      const firstName = await fetchFirstName(userId).catch(() => null);
      return { userId, firstName };
    },
    networkMode: 'always',
  });
  const save = useMutation({
    mutationFn: (input: { userId: string; firstName: string }) =>
      saveFirstName(input.userId, input.firstName),
    networkMode: 'always',
  });
  const guest = useMutation({ mutationFn: signInAsGuest, networkMode: 'always' });
  const [sentNote, setSentNote] = useState<string | undefined>();
  useAnnounce(sentNote);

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
    if (!checked.ok) return;
    if (isReviewEmail(checked.value)) {
      setStep({ step: 'password', email: checked.value });
      setSentNote(`${checked.value} signs in with a password.`);
    } else sendCodeTo(checked.value, false);
  }

  function sendCodeTo(address: string, again: boolean) {
    if (send.isPending) return;
    send.mutate(address, {
      onSuccess: () => {
        const sentAt = Date.now();
        setNow(sentAt);
        setCode('');
        setStep({ step: 'code', email: address, sentAt });
        setSentNote(
          again ? `We sent a new code to ${address}.` : `We sent a 6-digit code to ${address}.`,
        );
      },
    });
  }

  function signIn(address: string, by: 'code' | 'password' = 'code') {
    const checked = by === 'code' ? checkCode(code) : checkPassword(password);
    setCheckError(checked.ok ? undefined : checked.error);
    if (!checked.ok || verify.isPending) return;
    verify.mutate(
      by === 'code'
        ? { email: address, code: checked.value }
        : { email: address, password: checked.value },
      {
        onSuccess: ({ userId, firstName }) => {
          if (firstName === null || firstName.trim()) finishSignIn();
          else setStep({ step: 'name', userId });
        },
      },
    );
  }

  function saveName(userId: string) {
    const checked = checkFirstName(name);
    setCheckError(checked.ok ? undefined : checked.error);
    if (!checked.ok || save.isPending) return;
    save.mutate({ userId, firstName: checked.value }, { onSuccess: () => finishSignIn() });
  }

  function startAgain() {
    send.reset();
    verify.reset();
    setCheckError(undefined);
    setSentNote(undefined);
    setPassword('');
    setShowPassword(false);
    setStep({ step: 'email' });
  }

  // At the name step the person is already signed in, so closing still finishes what they started.
  const close = (
    <IconButton
      icon="x"
      label="Close"
      onPress={step.step === 'name' ? finishSignIn : cancelSignIn}
    />
  );

  return (
    <KeyboardAvoidingView style={styles.fill} behavior="padding">
      <Screen title="Sign in" header={<View style={styles.header}>{close}</View>}>
        {step.step === 'email' && isOnlineDemo() ? (
          <>
            <Text variant="body">
              This is a demo with sample stays and pretend payments. There&apos;s no need for an
              email: you get a guest account of your own, on this device only.
            </Text>
            {guest.error ? <Notice tone="error" messages={guestWords(guest.error)} /> : null}
            <Button
              label="Try it as a guest"
              loading={guest.isPending}
              onPress={() => guest.mutate(undefined, { onSuccess: () => finishSignIn() })}
              fullWidth
            />
          </>
        ) : null}

        {step.step === 'email' && !isOnlineDemo() ? (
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
            {inbox ? (
              <>
                <Text variant="body">
                  This is the demo, so no real email is sent. Your code is in the test inbox.
                </Text>
                <Button
                  label="Open the test inbox"
                  variant="quiet"
                  onPress={() => void WebBrowser.openBrowserAsync(inbox).catch(() => undefined)}
                  fullWidth
                />
              </>
            ) : null}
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
              autoFocus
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
              label={wait > 0 ? `Send a new code in ${wait} seconds` : 'Send a new code'}
              variant="quiet"
              disabled={wait > 0}
              loading={send.isPending}
              onPress={() => {
                verify.reset();
                setCheckError(undefined);
                sendCodeTo(step.email, true);
              }}
              fullWidth
            />
            {sentNote?.startsWith('We sent a new code') ? (
              <Text variant="small" color="soft">
                {sentNote}
              </Text>
            ) : null}
            <Button label="Use a different email" variant="quiet" onPress={startAgain} fullWidth />
          </>
        ) : null}

        {step.step === 'password' ? (
          <>
            <Text variant="heading" accessibilityRole="header">
              Enter your password
            </Text>
            <Text variant="body" color="soft">
              {step.email} signs in with a password.
            </Text>
            <Field
              label="Password"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                setCheckError(undefined);
                verify.reset();
              }}
              error={checkError ?? (verify.error ? passwordWords(verify.error) : undefined)}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="current-password"
              textContentType="password"
              autoFocus
              returnKeyType="done"
              onSubmitEditing={() => signIn(step.email, 'password')}
            />
            <Button
              label="Sign in"
              loading={verify.isPending}
              onPress={() => signIn(step.email, 'password')}
              fullWidth
            />
            <Button
              label={showPassword ? 'Hide password' : 'Show password'}
              variant="quiet"
              onPress={() => setShowPassword(!showPassword)}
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
              autoCapitalize="words"
              autoFocus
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
  header: { flex: 1, flexDirection: 'row', justifyContent: 'flex-end', marginBottom: -space.m },
});
