import { Redirect } from 'expo-router';

// Development only. In a release build __DEV__ is false, so the bundler drops
// the branch below and the gallery code never ships. A visit redirects home.
export default function GalleryRoute() {
  if (__DEV__) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { GalleryScreen } = require('@/features/dev-gallery/gallery-screen');
    return <GalleryScreen />;
  }
  return <Redirect href="/" />;
}
