import type { HostInstance } from 'react-native';

/** The phone's call doesn't exist in a browser, where a view is a page element. */
export function focusForReaders(view: HostInstance) {
  const element = view as unknown as HTMLElement;
  element.tabIndex = -1;
  element.focus({ preventScroll: true });
}
