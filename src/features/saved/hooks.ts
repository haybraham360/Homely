// Saved stays through TanStack Query. The heart changes at once and changes back if saving fails.
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { Alert } from 'react-native';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';

import { fetchSavedIds, fetchSavedStays, saveStay, SavedError, unsaveStay } from './api';
import { savedKeys } from './keys';
import { savedWords } from './present';

const MUTATION_KEY = ['saved', 'change'] as const;

function codeOf(error: unknown): string {
  return error instanceof SavedError ? error.code : 'unavailable';
}

function tellFailed(error: unknown, saving: boolean) {
  Alert.alert(saving ? 'Not saved' : 'Not removed', savedWords(codeOf(error), saving));
}

function useUserId(): string | null {
  return useSession().session?.user.id ?? null;
}

export function useSavedIds() {
  const userId = useUserId();
  return useQuery({
    queryKey: savedKeys.ids(userId),
    queryFn: fetchSavedIds,
    enabled: userId !== null,
  });
}

export function useSavedStays() {
  const userId = useUserId();
  return useQuery({
    queryKey: savedKeys.list(userId),
    queryFn: fetchSavedStays,
    enabled: userId !== null,
  });
}

/** Puts one stay in or out of the cached list of saved ids, if that list has loaded. */
function setSaved(queryClient: QueryClient, userId: string, id: string, saved: boolean) {
  queryClient.setQueryData<string[]>(savedKeys.ids(userId), (now) =>
    now === undefined
      ? undefined
      : saved
        ? [...now.filter((x) => x !== id), id]
        : now.filter((x) => x !== id),
  );
}

/** After sign-in, saves for the account just signed in, then loads that person's saves. */
function saveAfterSignIn(queryClient: QueryClient, id: string) {
  saveStay(id)
    .catch((error: unknown) => tellFailed(error, true))
    .finally(() => void queryClient.invalidateQueries({ queryKey: savedKeys.all }));
}

/**
 * The saved ids, and one toggle for every heart on a screen. Call it once per list and hand
 * each card a plain `saved` and the same `toggle`. The caller says what the heart should become,
 * so a full heart always removes, even before the saved list has loaded.
 */
export function useSaveToggle() {
  const queryClient = useQueryClient();
  const { session, keptUserId } = useSession();
  const userId = session?.user.id ?? null;
  const ids = useSavedIds();

  const { mutate } = useMutation({
    mutationKey: MUTATION_KEY,
    // Taps run one after another, so the last tap is what the server ends up with.
    scope: { id: 'saved' },
    // Offline answers at once with words, rather than waiting and losing the tap if the app closes.
    networkMode: 'always',
    mutationFn: ({ id, save, user }: { id: string; save: boolean; user: string }) =>
      save ? saveStay(id, user) : unsaveStay(id, user),
    onMutate: async ({ id, save, user }) => {
      await queryClient.cancelQueries({ queryKey: savedKeys.ids(user) });
      setSaved(queryClient, user, id, save);
    },
    onError: (error, { id, save, user }) => {
      // Undo only this stay, so other taps made meanwhile are kept.
      setSaved(queryClient, user, id, !save);
      tellFailed(error, save);
    },
    onSettled: () => {
      // Read the server again only once the last tap has finished.
      if (queryClient.isMutating({ mutationKey: MUTATION_KEY }) <= 1) {
        void queryClient.invalidateQueries({ queryKey: savedKeys.all });
      }
    },
  });

  const toggle = useCallback(
    (id: string, save: boolean, onFailed?: () => void) => {
      if (!userId && keptUserId) {
        // Signed in, but it can't be renewed without a connection.
        tellFailed(new SavedError('offline'), save);
        onFailed?.();
        return;
      }
      if (!userId) {
        // Saving asks for an account, then finishes the save (BUILD_PLAN Phase 6).
        if (save) askToSignIn(() => saveAfterSignIn(queryClient, id));
        return;
      }
      mutate({ id, save, user: userId }, { onError: onFailed });
    },
    [userId, keptUserId, queryClient, mutate],
  );

  return { savedIds: ids.data, toggle };
}

/** For one heart: is this stay saved. Unknown counts as not saved until the list loads. */
export function isSaved(savedIds: string[] | undefined, id: string): boolean {
  return savedIds?.includes(id) ?? false;
}
