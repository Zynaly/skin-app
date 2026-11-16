import { Stack } from 'expo-router';

import { colors } from '@/theme';

/** The main screens are plain stacked pages: there is no bottom tab bar. Home's quick actions navigate. */
export default function MainLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Screen name="home" options={{ animation: 'fade' }} />
    </Stack>
  );
}
