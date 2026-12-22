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
