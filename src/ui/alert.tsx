// The phone's own message box. Browsers have none that fits, so they use alert.web.tsx.
export { Alert } from 'react-native';

/** Only browsers need a place to draw it. */
export function AlertHost() {
  return null;
}
