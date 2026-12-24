import { AccessibilityInfo, type HostInstance } from 'react-native';

/** Moves the screen reader to something that just appeared. */
export function focusForReaders(view: HostInstance) {
  AccessibilityInfo.sendAccessibilityEvent(view, 'focus');
}
