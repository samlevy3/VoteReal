import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider, usePathname } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, useColorScheme, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { APP_FONTS } from '@/constants/fonts';
import { Colors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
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
  const { session, startAnonymous } = useSession();
  // Wait for the font so text doesn't jump; if it can't load, carry on with the system font.
  const [fontsLoaded, fontError] = useFonts(APP_FONTS);
  const ready = (session !== undefined || !isConfigured) && (fontsLoaded || !!fontError);
  const userId = session?.user.id;

  // Opened from a shared link (e.g. /bill/…) without an account: start one quietly and show that page,
  // instead of the welcome screen, which would send them to the home feed afterwards.
  const pathname = usePathname();
  const [deepLink] = useState(() => (pathname && pathname !== '/' && pathname !== '/sign-in' ? pathname : null));
  const [autoFailed, setAutoFailed] = useState(false);
  const autoStarting = isConfigured && session === null && !!deepLink && !autoFailed;
  const started = useRef(false); // once only: startAnonymous changes identity as the session loads
  useEffect(() => {
    if (!autoStarting || started.current) return;
    started.current = true;
    startAnonymous().catch(() => setAutoFailed(true));
  }, [autoStarting, startAnonymous]);

  useEffect(() => {
    if (ready && !autoStarting) SplashScreen.hideAsync();
  }, [ready, autoStarting]);

  // Refresh the push token silently if permission was already granted.
  useEffect(() => {
    if (userId) registerForPush(userId, { prompt: false }).catch(() => {});
  }, [userId]);

  useNotificationRouting(Boolean(userId));

  if (!isConfigured) return <SetupNeeded />;
  if (!ready || autoStarting) return null;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="bill/[id]" options={detailOptions} />
        <Stack.Screen name="member/[id]" options={detailOptions} />
        <Stack.Screen name="district" options={{ headerShown: true, headerBackTitle: 'Back', headerShadowVisible: false, presentation: 'modal' }} />
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

/** Detail pages. Opened from a shared link there's nothing to go back to, so offer the home feed instead. */
const detailOptions = () => ({
  headerShown: true,
  title: '',
  headerBackTitle: 'Back',
  headerShadowVisible: false,
  headerLeft: router.canGoBack() ? undefined : () => <HomeButton />,
});

function HomeButton() {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="link" accessibilityLabel="Go to VoteReal home" onPress={() => router.replace('/')} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.two }}>
      <ThemedText style={{ color: theme.accent, fontWeight: 600 }}>‹ VoteReal</ThemedText>
    </Pressable>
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
