import { AccessibilityInfo } from 'react-native';

/** Reads `message` aloud to people using a screen reader. */
export function announce(message: string) {
  AccessibilityInfo.announceForAccessibility(message);
}
