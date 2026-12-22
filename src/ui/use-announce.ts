import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Reads `message` aloud when it appears or changes. Android does this itself
 * through accessibilityLiveRegion, so this speaks on iOS only.
 */
export function useAnnounce(message: string | undefined) {
  useEffect(() => {
    if (message && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}
