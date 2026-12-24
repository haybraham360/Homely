import { useEffect } from 'react';

import { announce } from './announce';

/**
 * Reads `message` aloud when it appears or changes, on iOS and Android.
 * Used instead of live regions, which Android often skips for new views.
 */
export function useAnnounce(message: string | undefined) {
  useEffect(() => {
    if (message) announce(message);
  }, [message]);
}
