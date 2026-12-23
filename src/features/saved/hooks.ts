// Saved stays through TanStack Query. The heart changes at once and changes back if saving fails.
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';

import { fetchSavedIds, fetchSavedStays, saveStay, SavedError, unsaveStay } from './api';
import { savedKeys } from './keys';
import { savedWords } from './present';

function codeOf(error: unknown): string {
  return error instanceof SavedError ? error.code : 'unavailable';
}

function tellFailed(error: unknown, saving: boolean) {
  Alert.alert(saving ? 'Not saved' : 'Not removed', savedWords(codeOf(error), saving));
}

export function useSavedIds() {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  return useQuery({
    queryKey: savedKeys.ids(userId),
    queryFn: fetchSavedIds,
    enabled: userId !== null,
  });
}

export function useSavedStays() {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  return useQuery({
    queryKey: savedKeys.list(userId),
    queryFn: fetchSavedStays,
    enabled: userId !== null,
  });
}

/** After sign-in the person's own saves load fresh, then this one is added. */
function saveAfterSignIn(queryClient: QueryClient, id: string) {
  saveStay(id)
    .catch((error: unknown) => tellFailed(error, true))
    .finally(() => void queryClient.invalidateQueries({ queryKey: savedKeys.all }));
}

/** Returns whether a stay is saved, and a toggle for its heart. */
export function useSaveToggle() {
  const queryClient = useQueryClient();
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const ids = useSavedIds();

  const mutation = useMutation({
    mutationFn: ({ id, save }: { id: string; save: boolean }) =>
      save ? saveStay(id) : unsaveStay(id),
    onMutate: async ({ id, save }) => {
      const key = savedKeys.ids(userId);
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<string[]>(key);
      queryClient.setQueryData<string[]>(key, (now = []) =>
        save ? [...now.filter((x) => x !== id), id] : now.filter((x) => x !== id),
      );
      return { before };
    },
    onError: (error, { save }, context) => {
      queryClient.setQueryData(savedKeys.ids(userId), context?.before);
      tellFailed(error, save);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: savedKeys.all }),
  });

  const saved = new Set(ids.data ?? []);
  return {
    isSaved: (id: string) => saved.has(id),
    /** False until this person's saves have loaded. */
    known: ids.data !== undefined,
    toggle: (id: string) => {
      if (!userId) {
        // Saving asks for an account, then finishes the save (BUILD_PLAN Phase 6).
        askToSignIn(() => saveAfterSignIn(queryClient, id));
        return;
      }
      mutation.mutate({ id, save: !saved.has(id) });
    },
  };
}
