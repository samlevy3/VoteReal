import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { SeatMark } from '@/components/seat-arc';
import { ThemedText } from '@/components/themed-text';
import { Button, Card } from '@/components/ui';
import { APP_FONT } from '@/constants/fonts';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { castVote, fetchSampleBill, useLoad } from '@/lib/data';
import { useSession } from '@/lib/session';
import { continueWithGoogle, googleAuthEnabled, takeRedirectError } from '@/lib/google';
import { pendingLink, setPendingLink } from '@/lib/pending-link';
import { emailAuthEnabled } from '@/lib/supabase';

export default function SignIn() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { startAnonymous, sendEmailCode, verifyEmailCode, jurisdictions } = useSession();
  const [mode, setMode] = useState<'start' | 'email' | 'code'>('start');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sample = useLoad(fetchSampleBill, 'sample').data;

  /** Their first vote: start an account quietly, record it, and show how the council voted. */
  const tryIt = (id: string, vote: boolean) =>
    run(async () => {
      setPendingLink(`/bill/${id}`); // so the vote screen doesn't open setup before we get there
      try {
        await startAnonymous();
        await castVote(id, vote);
        router.push({ pathname: '/bill/[id]', params: { id } });
      } finally {
        setPendingLink(null);
      }
    });

  /** Start, then carry on to the shared page they came for, if any. */
  const begin = async () => {
    const next = pendingLink();
    await startAnonymous();
    setPendingLink(null);
    if (next) router.replace(next as Href);
  };

  // Coming back from Google without finishing.
  useEffect(() => {
    const err = takeRedirectError();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (err) setError(`Google sign-in didn't finish. ${err.message}`);
  }, []);

  async function run(fn: () => Promise<void>, next?: () => void) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      next?.();
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg);
      if (Platform.OS !== 'web') Alert.alert('Sign-in problem', msg);
    } finally {
      setBusy(false);
    }
  }

  const input = [styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.backgroundElement }];

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.safe, { backgroundColor: theme.brand }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <SeatMark width={132} color={theme.brandText} yours="#FFFFFF" />
          <ThemedText type="title" accessibilityRole="header" style={{ color: theme.brandText }}>
            Open Seat
          </ThemedText>
          <ThemedText style={{ fontSize: 19, lineHeight: 27, color: theme.brandText }}>
            Vote on the same bills as your city council, then see who votes like you.
            {jurisdictions.length ? ` Now in ${jurisdictions.map((j) => j.name).join(', ').replace(/, ([^,]+)$/, jurisdictions.length > 1 ? ' and $1' : ', $1')}.` : ''}
          </ThemedText>
        </View>
        <View style={[styles.sheet, { backgroundColor: theme.background }]}>
        <View style={[styles.wrap, { paddingBottom: insets.bottom + Spacing.four }]}>
        {mode === 'start' && sample?.ai_summary ? (
          <Card style={{ gap: Spacing.three }}>
            <ThemedText type="small" themeColor="textSecondary">
              Try a real one. The council was split on this bill.
            </ThemedText>
            <View style={{ gap: Spacing.one }}>
              <ThemedText style={{ fontSize: 19, lineHeight: 25, fontWeight: 700 }}>{sample.title}</ThemedText>
              <ThemedText>{sample.ai_summary.one_liner}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Summary written by AI from the official text.
              </ThemedText>
            </View>
            <View style={{ flexDirection: 'row', gap: Spacing.two }}>
              <Button label="No" variant="no" style={{ flex: 1 }} disabled={busy} onPress={() => tryIt(sample.id, false)} accessibilityLabel="Vote no" />
              <Button label="Yes" variant="yes" style={{ flex: 1 }} disabled={busy} onPress={() => tryIt(sample.id, true)} accessibilityLabel="Vote yes" />
            </View>
          </Card>
        ) : null}

        <View style={{ gap: Spacing.three }}>
          {mode === 'start' ? (
            <>
              <Button label="Get started" loading={busy} onPress={() => run(begin)} />
              {googleAuthEnabled ? (
                <Button label="Sign in with Google" variant="secondary" disabled={busy} onPress={() => run(() => continueWithGoogle('signIn', pendingLink() ?? '/'))} />
              ) : null}
              {emailAuthEnabled ? <Button label="I have an account" variant="ghost" onPress={() => setMode('email')} /> : null}
              <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
                {googleAuthEnabled || emailAuthEnabled ? 'No sign-up needed. You can save your votes to an account later.' : 'No sign-up needed.'}
              </ThemedText>
            </>
          ) : mode === 'email' ? (
            <>
              <TextInput
                style={input}
                placeholder="you@example.com"
                placeholderTextColor={theme.textSecondary}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                value={email}
                onChangeText={setEmail}
                accessibilityLabel="Email"
              />
              <Button label="Email me a code" loading={busy} disabled={!email.includes('@')} onPress={() => run(() => sendEmailCode(email.trim()), () => setMode('code'))} />
              <Button label="Back" variant="ghost" onPress={() => setMode('start')} />
            </>
          ) : (
            <>
              <ThemedText themeColor="textSecondary">Enter the 6-digit code we sent to {email}.</ThemedText>
              <TextInput
                style={input}
                placeholder="123456"
                placeholderTextColor={theme.textSecondary}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                value={code}
                onChangeText={setCode}
                accessibilityLabel="Verification code"
              />
              <Button label="Sign in" loading={busy} disabled={code.trim().length < 6} onPress={() => run(() => verifyEmailCode(email.trim(), code.trim()))} />
              <Button label="Use a different email" variant="ghost" onPress={() => setMode('email')} />
            </>
          )}
          {error ? (
            <ThemedText type="small" style={{ color: theme.no, textAlign: 'center' }}>
              {error}
            </ThemedText>
          ) : null}
        </View>
        </View>
        </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  hero: { gap: Spacing.three, paddingHorizontal: Spacing.four, paddingTop: Spacing.five, paddingBottom: Spacing.five, maxWidth: 520, width: '100%', alignSelf: 'center' },
  sheet: { flexGrow: 1, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  wrap: { flexGrow: 1, gap: Spacing.four, padding: Spacing.four, maxWidth: 520, width: '100%', alignSelf: 'center' },
  input: { fontFamily: APP_FONT, borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.three, paddingVertical: 14, fontSize: 17 },
});
