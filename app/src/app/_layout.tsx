import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Colors, Spacing } from '@/constants/theme';
import { registerForPush, useNotificationRouting } from '@/lib/notifications';
import { SessionProvider, useSession } from '@/lib/session';
import { isConfigured } from '@/lib/supabase';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const scheme = useColorScheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  return (
    <ThemeProvider value={{ ...base, colors: { ...base.colors, background: colors.background, primary: colors.accent } }}>
      <SessionProvider>
        <Root />
      </SessionProvider>
    </ThemeProvider>
  );
}

function Root() {
  const { session } = useSession();
  const ready = session !== undefined || !isConfigured;
  const userId = session?.user.id;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  // Refresh the push token silently if permission was already granted.
  useEffect(() => {
    if (userId) registerForPush(userId, { prompt: false }).catch(() => {});
  }, [userId]);

  useNotificationRouting(Boolean(userId));

  if (!isConfigured) return <SetupNeeded />;
  if (!ready) return null;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="bill/[id]" options={{ headerShown: true, title: '', headerBackTitle: 'Back', headerShadowVisible: false }} />
        <Stack.Screen name="member/[id]" options={{ headerShown: true, title: '', headerBackTitle: 'Back', headerShadowVisible: false }} />
        <Stack.Screen name="district" options={{ headerShown: true, headerBackTitle: 'Back', headerShadowVisible: false, presentation: 'modal' }} />
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

function SetupNeeded() {
  return (
    <View style={styles.setup}>
      <ThemedText type="subtitle">Almost there</ThemedText>
      <ThemedText>
        Copy app/.env.example to app/.env and fill in EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY from your
        Supabase project (Project Settings → API), then restart Expo.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  setup: { flex: 1, justifyContent: 'center', padding: Spacing.four, gap: Spacing.three, maxWidth: 560, alignSelf: 'center' },
});
