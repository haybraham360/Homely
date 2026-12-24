// Native-only modules swapped for simple stand-ins in unit tests.
require('react-native-gesture-handler/jestSetup');
require('react-native-reanimated').setUpTests();

// The phone's own sheet can't run in tests: show its content while it is open.
jest.mock('@expo/ui', () => ({
  BottomSheet: ({ isPresented, children }) => (isPresented ? children : null),
  RNHostView: ({ children }) => children,
}));

// Gesture Handler asks Worklets for the UI runtime, which tests don't have.
jest.mock('react-native-worklets', () => ({
  ...jest.requireActual('react-native-worklets'),
  getUIRuntimeHolder: () => ({}),
}));

// Fixed safe-area sizes in tests.
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);

// Navigation is checked on the phone; tests only check that screens ask for it.
jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
}));

// Phone storage and network status, as simple stand-ins.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-network', () => ({
  // Never answers: it would undo a test's own onlineManager.setOnline(false).
  getNetworkStateAsync: () => new Promise(() => {}),
  addNetworkStateListener: () => ({ remove: () => {} }),
}));

// Local-only settings, so the app's clients can be built. Never real keys.
process.env.EXPO_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';

// Maps draw natively; in tests they are plain views.
jest.mock('react-native-maps', () => {
  const { createElement } = require('react');
  const { View } = require('react-native');
  const MapView = (props) => createElement(View, props);
  const Circle = () => null;
  const Marker = (props) => createElement(View, props);
  return { __esModule: true, default: MapView, Circle, Marker, PROVIDER_GOOGLE: 'google' };
});

// Wait longer than the usual second for text to appear, so a busy computer can't fail a test.
require('@testing-library/react-native').configure({ asyncUtilTimeout: 4000 });
