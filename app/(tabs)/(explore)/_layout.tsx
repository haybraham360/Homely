import { Stack } from 'expo-router';

// Explore, Search and Results share the Explore tab, so the tab bar stays under results.
export default function ExploreLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
