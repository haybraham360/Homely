// Account (docs/07): name, email, phone, sign out, delete account.
// Signed out: an invitation to sign in. Photo, notifications, help, terms and privacy come
// later (PROGRESS.md). The gallery link shows only in development builds.
import type { Session } from '@supabase/supabase-js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { space } from '@/theme';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Field } from '@/ui/field';
import { Notice } from '@/ui/notice';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { useAnnounce } from '@/ui/use-announce';

import {
  checkLastName,
  DELETE_CONFIRM,
  deleteWords,
  detailsWords,
  nameSaveWords,
  NO_PHONE,
} from './account';
import { askToSignIn } from './after-sign-in';
import { AccountError, deleteAccount, fetchProfile, saveName, signOut, type Profile } from './api';
import { accountKeys } from './keys';
import { useSession } from './session';
import { checkFirstName, FIRST_NAME_MAX, signInErrorCode, signOutWords } from './sign-in';

export function AccountScreen() {
  const { ready, session } = useSession();
  return (
    <Screen title="Account">
      {!ready ? (
        <Skeleton height={96} />
      ) : session ? (
        <SignedIn session={session} />
      ) : (
        <EmptyState
          icon="user"
          title="Sign in to manage your account"
          message="Save stays, book and message hosts once you're signed in."
          action={{ label: 'Sign in', onPress: () => askToSignIn() }}
        />
      )}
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
  );
}

function SignedIn({ session }: { session: Session }) {
  const userId = session.user.id;
  const queryClient = useQueryClient();
  const profile = useQuery({
    queryKey: accountKeys.profile(userId),
    queryFn: () => fetchProfile(userId),
  });

  // Nothing one person saw is kept for the next person on this phone.
  const leave = useMutation({
    mutationFn: signOut,
    networkMode: 'always',
    onSuccess: () => queryClient.clear(),
  });
  const remove = useMutation({
    mutationFn: () => deleteAccount(),
    networkMode: 'always',
    onSuccess: async () => {
      // The server has already ended every session; this clears the one kept on this phone.
      await signOut().catch(() => {});
      queryClient.clear();
      Alert.alert('Account deleted', 'Your account and personal details have been removed.');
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
        <NameForm userId={userId} profile={profile.data} />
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
        <Text variant="body">{session.user.email}</Text>
      </View>

      <View style={styles.section}>
        <Text variant="heading" accessibilityRole="header">
          Phone
        </Text>
        <Text variant="body" color={profile.data?.phone ? 'ink' : 'soft'}>
          {profile.data?.phone ?? NO_PHONE}
        </Text>
      </View>

      {leave.error ? <Notice tone="error" messages={signOutWords(leave.error)} /> : null}
      <Button
        label="Sign out"
        variant="quiet"
        icon="log-out"
        loading={leave.isPending}
        disabled={remove.isPending}
        onPress={() => leave.mutate()}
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

function NameForm({ userId, profile }: { userId: string; profile: Profile }) {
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
        autoComplete="family-name"
        textContentType="familyName"
        autoCapitalize="words"
        maxLength={FIRST_NAME_MAX}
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
  sections: { gap: space.xl },
  section: { gap: space.s },
});
