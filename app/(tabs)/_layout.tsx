import { Tabs } from 'expo-router';
import { Platform, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CrashScreen } from '@/features/crash/crash-screen';
import { useUnreadTotal } from '@/features/messages/hooks';
import { colors, fonts } from '@/theme';
import { Icon, type IconName } from '@/ui/icon';
import { Text } from '@/ui/text';

/** A tab that breaks leaves the others, and the tab bar, working. */
export const unstable_settings = { screenErrorBoundary: CrashScreen };

function tabIcon(name: IconName) {
  // eslint-disable-next-line react/display-name
  return ({ color }: { color: ColorValue }) => <Icon name={name} size={24} tint={color} />;
}

// The chosen tab is shown by weight and colour, not colour alone. Labels grow with
// the text size up to 1.3 times and shrink to fit, so "Messages" fits a small phone's tab.
function tabLabel(title: string) {
  // eslint-disable-next-line react/display-name
  return ({ focused }: { focused: boolean }) => (
    <Text
      variant="tabLabel"
      color={focused ? 'indigo' : 'soft'}
      maxFontSizeMultiplier={1.3}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.8}
      style={focused ? { fontFamily: fonts.bold } : null}
    >
      {title}
    </Text>
  );
}

const TAB_BAR = 58;

function tab(title: string, icon: IconName) {
  return { title, tabBarIcon: tabIcon(icon), tabBarLabel: tabLabel(title) };
}

export default function TabsLayout() {
  const unread = useUnreadTotal();
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.indigo,
        tabBarInactiveTintColor: colors.soft,
        tabBarStyle: {
          backgroundColor: colors.white,
          borderTopColor: colors.pale,
          // The usual 49 cuts the labels off where there is no space below the bar to spill into.
          ...(Platform.OS === 'ios' ? null : { height: TAB_BAR + bottom }),
        },
      }}
    >
      <Tabs.Screen name="(explore)" options={tab('Explore', 'search')} />
      <Tabs.Screen name="saved" options={tab('Saved', 'heart')} />
      <Tabs.Screen name="trips" options={tab('Trips', 'briefcase')} />
      <Tabs.Screen
        name="messages"
        options={{
          ...tab('Messages', 'message-square'),
          tabBarBadge: unread > 0 ? (unread > 99 ? '99+' : unread) : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.indigo, color: colors.white },
          tabBarAccessibilityLabel: unread > 0 ? `Messages, ${unread} unread` : 'Messages',
        }}
      />
      <Tabs.Screen name="account" options={tab('Account', 'user')} />
    </Tabs>
  );
}
