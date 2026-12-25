// Account (docs/07): name, email, phone, sign out, delete account.
// Signed out: an invitation to sign in. Help, terms and privacy show for everyone, once set. The
// photo comes later (PROGRESS.md). The gallery link shows only in development builds.
import type { Session } from '@supabase/supabase-js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native';

import { PushSetting } from '@/features/notifications/push-offer';
import { HostingLink } from '@/features/hosting/hosting-link';
import { useUnsent } from '@/features/messages/unsent';
import { getLinks } from '@/lib/links';
import { space } from '@/theme';
import { Alert } from '@/ui/alert';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Field, type FieldHandle } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { LegalLinks, SupportButton } from '@/ui/link-buttons';
import { useAnnounce } from '@/ui/use-announce';

import {
  checkLastName,
  DELETE_CONFIRM,
  GUEST_NO_EMAIL,
  GUEST_SIGN_OUT,
  deleteWords,
  detailsWords,
  nameSaveWords,
  NO_PHONE,
} from './account';
import { askToSignIn } from './after-sign-in';
import { AccountError, deleteAccount, fetchProfile, saveName, signOut, type Profile } from './api';
import { forgetThisPhone } from './forget';
import { accountKeys } from './keys';
import { useSession } from './session';
import { checkFirstName, FIRST_NAME_MAX, signInErrorCode, signOutWords } from './sign-in';

export function AccountScreen() {
  const { ready, session, keptUserId } = useSession();
  return (
    <KeyboardAvoidingView style={styles.fill} behavior="padding">
      <Screen title="Account">
        {!ready ? (
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Loading your account"
          >
            <Skeleton height={96} />
          </View>
        ) : session ? (
          <SignedIn session={session} />
        ) : keptUserId ? (
          <CannotRenew />
        ) : (
          <EmptyState
            icon="user"
            title="Sign in to manage your account"
            message="Save stays, book and message hosts once you're signed in."
            action={{ label: 'Sign in', onPress: () => askToSignIn() }}
          />
        )}
        <Help />
        {__DEV__ ? (
          <Button
            label="Component gallery"
            variant="quiet"
            icon="grid"
            hint="Development only"
            onPress={() => router.push('/gallery')}
          />
        ) : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}

function Help() {
  const links = getLinks();
  if (!links.terms && !links.privacy && !links.whatsApp) return null;
  return (
    <View style={styles.section}>
      <Text variant="heading" accessibilityRole="header">
        Help
      </Text>
      <SupportButton />
      <LegalLinks />
    </View>
  );
}

/** Asks first when signing out would lose something: unsent messages, or a guest's whole account. */
function useSignOutPress(signOutNow: () => void, guest = false) {
  const waiting = useUnsent().length;
  return () => {
    if (waiting === 0 && !guest) return signOutNow();
    const unsent =
      waiting === 1
        ? "1 message hasn't been sent yet. Signing out deletes it."
        : `${waiting} messages haven't been sent yet. Signing out deletes them.`;
    Alert.alert(
      guest ? 'Sign out and lose this account?' : 'Sign out and delete unsent messages?',
      [guest ? GUEST_SIGN_OUT : '', waiting > 0 ? unsent : ''].filter(Boolean).join(' '),
      [
        { text: 'Stay signed in', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: signOutNow },
      ],
    );
  };
}

/**
 * Still this person's phone, but the sign-in can't be renewed with no network. Their saved trips
 * still open, so this must not look signed out, and signing out must work here too.
 */
function CannotRenew() {
  const queryClient = useQueryClient();
  const leave = useMutation({
    mutationFn: signOut,
    networkMode: 'always',
    onSuccess: () => forgetThisPhone(queryClient),
  });
  const pressSignOut = useSignOutPress(() => leave.mutate());
  return (
    <View style={styles.sections}>
      <Notice
        tone="warning"
        title="You're offline"
        messages="Connect to the internet to see your account. Your saved trips still open on this phone until you sign out."
      />
      {leave.error ? <Notice tone="error" messages={signOutWords(leave.error)} /> : null}
      <Button
        label="Sign out"
        variant="quiet"
        icon="log-out"
        loading={leave.isPending}
        onPress={pressSignOut}
      />
    </View>
  );
}

function SignedIn({ session }: { session: Session }) {
  const userId = session.user.id;
  const queryClient = useQueryClient();
  const profile = useQuery({
    queryKey: accountKeys.profile(userId),
    queryFn: () => fetchProfile(userId),
  });

  const leave = useMutation({
    mutationFn: signOut,
    networkMode: 'always',
    onSuccess: () => forgetThisPhone(queryClient),
  });
  const pressSignOut = useSignOutPress(() => leave.mutate(), session.user.is_anonymous);
  const remove = useMutation({
    mutationFn: () => deleteAccount(),
    networkMode: 'always',
    onSuccess: async () => {
      // The server has already ended every session; this clears the one kept on this phone.
      await signOut().catch(() => {});
      await forgetThisPhone(queryClient);
      Alert.alert('Account deleted', 'Your account and personal details have been removed.');
    },
    onError: async (error) => {
      // The session has ended (perhaps by a deletion that finished): show the signed-out
      // screen so signing in again is one tap away.
      if (error instanceof AccountError && error.code === 'not_signed_in') {
        await signOut().catch(() => {});
        await forgetThisPhone(queryClient);
        Alert.alert('Signed out', deleteWords('not_signed_in'));
      }
    },
  });

  function confirmDelete() {
    Alert.alert(DELETE_CONFIRM.title, DELETE_CONFIRM.message, [
      { text: 'Keep my account', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: () => remove.mutate() },
    ]);
  }

  const deleteError = remove.error
    ? deleteWords(remove.error instanceof AccountError ? remove.error.code : 'unavailable')
    : undefined;

  return (
    <View style={styles.sections}>
      {profile.isPending && profile.fetchStatus !== 'paused' ? (
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading your details">
          <Skeleton height={180} />
        </View>
      ) : profile.data ? (
        <NameForm userId={userId} profile={profile.data} busy={remove.isPending} />
      ) : (
        <Notice
          tone={profile.fetchStatus === 'paused' ? 'warning' : 'error'}
          messages={detailsWords(
            profile.fetchStatus === 'paused' || signInErrorCode(profile.error) === 'offline',
          )}
          action={{ label: 'Try again', onPress: () => void profile.refetch() }}
        />
      )}

      <View style={styles.section}>
        <Text variant="heading" accessibilityRole="header">
          Email
        </Text>
        {session.user.is_anonymous ? (
          <Text variant="body" color="soft">
            {GUEST_NO_EMAIL}
          </Text>
        ) : (
          <Text variant="body">{session.user.email}</Text>
        )}
      </View>

      {profile.data ? (
        <View style={styles.section}>
          <Text variant="heading" accessibilityRole="header">
            Phone
          </Text>
          <Text variant="body" color={profile.data.phone ? 'ink' : 'soft'}>
            {profile.data.phone ?? NO_PHONE}
          </Text>
        </View>
      ) : null}

      <HostingLink userId={userId} />
      <PushSetting userId={userId} />

      {leave.error ? <Notice tone="error" messages={signOutWords(leave.error)} /> : null}
      <Button
        label="Sign out"
        variant="quiet"
        icon="log-out"
        hint={session.user.is_anonymous ? 'Asks you to confirm first' : undefined}
        loading={leave.isPending}
        disabled={remove.isPending}
        onPress={pressSignOut}
      />

      <View style={styles.section}>
        <Text variant="heading" accessibilityRole="header">
          Delete account
        </Text>
        <Text variant="small" color="soft">
          Removes your name, phone and saved stays, and signs you out everywhere.
        </Text>
        {deleteError ? <Notice tone="error" messages={deleteError} /> : null}
        <Button
          label="Delete account"
          variant="danger"
          icon="trash-2"
          loading={remove.isPending}
          disabled={leave.isPending}
          hint="Asks you to confirm first"
          onPress={confirmDelete}
        />
      </View>
    </View>
  );
}

function NameForm({ userId, profile, busy }: { userId: string; profile: Profile; busy: boolean }) {
  const lastField = useRef<FieldHandle>(null);
  const queryClient = useQueryClient();
  const [first, setFirst] = useState(profile.first_name);
  const [last, setLast] = useState(profile.last_name);
  const [errors, setErrors] = useState<{ first?: string; last?: string }>({});
  const [saved, setSaved] = useState(false);
  useAnnounce(saved ? 'Name saved' : undefined);

  const save = useMutation({
    mutationFn: (input: { first: string; last: string }) =>
      saveName(userId, input.first, input.last),
    networkMode: 'always',
    onSuccess: (_data, input) => {
      setSaved(true);
      queryClient.setQueryData<Profile>(accountKeys.profile(userId), (now) =>
        now ? { ...now, first_name: input.first, last_name: input.last } : now,
      );
    },
  });

  const changed = first.trim() !== profile.first_name || last.trim() !== profile.last_name;

  function submit() {
    const f = checkFirstName(first);
    const l = checkLastName(last);
    setErrors({ first: f.ok ? undefined : f.error, last: l.ok ? undefined : l.error });
    if (f.ok && l.ok && !save.isPending) save.mutate({ first: f.value, last: l.value });
  }

  function edited() {
    setSaved(false);
    save.reset();
  }

  return (
    <View style={styles.section}>
      <Text variant="heading" accessibilityRole="header">
        Your name
      </Text>
      <Text variant="small" color="soft">
        Hosts see your first name when you book or message them.
      </Text>
      <Field
        label="First name"
        value={first}
        onChangeText={(text) => {
          setFirst(text);
          setErrors((e) => ({ ...e, first: undefined }));
          edited();
        }}
        error={errors.first}
        autoComplete="given-name"
        textContentType="givenName"
        autoCapitalize="words"
        maxLength={FIRST_NAME_MAX}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => lastField.current?.focus()}
      />
      <Field
        label="Last name (optional)"
        value={last}
        onChangeText={(text) => {
          setLast(text);
          setErrors((e) => ({ ...e, last: undefined }));
          edited();
        }}
        error={errors.last}
        ref={lastField}
        autoComplete="family-name"
        textContentType="familyName"
        autoCapitalize="words"
        maxLength={FIRST_NAME_MAX}
        returnKeyType="done"
        onSubmitEditing={() => changed && submit()}
      />
      {save.error ? (
        <Notice tone="error" messages={nameSaveWords(signInErrorCode(save.error) === 'offline')} />
      ) : null}
      {saved ? (
        <Text variant="small" color="soft">
          Name saved.
        </Text>
      ) : null}
      <Button label="Save name" loading={save.isPending} disabled={!changed} onPress={submit} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sections: { gap: space.xl },
  section: { gap: space.s },
});
