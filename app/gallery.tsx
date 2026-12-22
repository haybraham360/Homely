import { Redirect } from 'expo-router';

// Development only. In a release build __DEV__ is false, this redirects home,
// and the gallery code is left out of the app.
export default function GalleryRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { GalleryScreen } = require('@/features/dev-gallery/gallery-screen');
  return <GalleryScreen />;
}
