import { useState } from 'react';
import { Alert, StyleSheet, TextInput } from 'react-native';

import { CityPicker } from '@/components/city-picker';
import { SaveWithGoogle } from '@/components/google-account';
import { FollowPicker } from '@/components/follow-picker';
import { NotificationSettings } from '@/components/notification-settings';
import { ExternalLink } from '@/components/external-link';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Screen, SectionLabel } from '@/components/ui';
import { APP_FONT } from '@/constants/fonts';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useSession } from '@/lib/session';
import { confirmAction, googleAuthEnabled } from '@/lib/google';
import { emailAuthEnabled } from '@/lib/supabase';

export default function SettingsScreen() {
  const { session, isAnonymous, signOut, jurisdictions, profile, updateProfile } = useSession();

  return (
    <Screen keyboardShouldPersistTaps="handled">
      <ThemedText type="subtitle" accessibilityRole="header">
        Settings
      </ThemedText>

      {jurisdictions.length > 1 ? <SectionLabel>City</SectionLabel> : null}
      <CityPicker />

      {profile ? (
        <>
          <SectionLabel>What I follow</SectionLabel>
          <Card style={{ gap: Spacing.three }}>
            <ThemedText themeColor="textSecondary">These bills come first when you vote.</ThemedText>
            <FollowPicker value={profile} onChange={(f) => updateProfile({ notify_subjects: f.notify_subjects, notify_impacts: f.notify_impacts }).catch(() => {})} />
          </Card>
        </>
      ) : null}

      <NotificationSettings />

      <SectionLabel>Account</SectionLabel>
      {isAnonymous && googleAuthEnabled ? <SaveWithGoogle /> : null}
      {isAnonymous && emailAuthEnabled ? <LinkEmail /> : isAnonymous ? (
        googleAuthEnabled ? null : (
          <Card>
            <ThemedText themeColor="textSecondary">Your votes are saved to this device&apos;s account.</ThemedText>
          </Card>
        )
      ) : (
        <Card>
          <ThemedText>Signed in as {session?.user.email}</ThemedText>
        </Card>
      )}
      <Button
        label="Sign out"
        variant="secondary"
        onPress={() => {
          const go = () => signOut().catch((e) => Alert.alert('Sign out failed', e.message));
          if (isAnonymous) {
            confirmAction('Sign out?', "Votes you haven't saved to an account can't be recovered after signing out.", 'Sign out').then(
              (ok) => {
                if (ok) go();
              },
            );
          } else go();
        }}
      />

      <SectionLabel>About</SectionLabel>
      <Card>
        <ThemedText themeColor="textSecondary">
          Bills and votes come from official sources and update twice a day. Official summaries are shown as published;
          summaries labeled AI are written from the official text and can contain mistakes. Sources:
        </ThemedText>
        {jurisdictions.map((j) => (
          <ExternalLink key={j.id} href={j.source_url as `https://${string}`}>
            <ThemedText type="linkPrimary">
              {j.name}: {j.source_url.replace('https://', '')} ↗
            </ThemedText>
          </ExternalLink>
        ))}
        <ThemedText type="small" themeColor="textSecondary">
          Open Seat is not affiliated with any government. Your votes are private and are not official.
        </ThemedText>
      </Card>
    </Screen>
  );
}

function LinkEmail() {
  const { linkEmail, verifyLinkedEmail } = useSession();
  const theme = useTheme();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const input = [styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }];

  async function run(fn: () => Promise<void>, onOk: () => void) {
    setBusy(true);
    try {
      await fn();
      onOk();
    } catch (e) {
      Alert.alert('Something went wrong', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card style={{ gap: Spacing.three }}>
      <ThemedText themeColor="textSecondary">
        Add your email to keep your votes if you switch phones. We&apos;ll send a 6-digit code.
      </ThemedText>
      {!sent ? (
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
          <Button label="Send code" loading={busy} disabled={!email.includes('@')} onPress={() => run(() => linkEmail(email.trim()), () => setSent(true))} />
        </>
      ) : (
        <>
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
          <Button label="Verify" loading={busy} disabled={code.trim().length < 6} onPress={() => run(() => verifyLinkedEmail(email.trim(), code.trim()), () => undefined)} />
          <Button label="Use a different email" variant="ghost" onPress={() => setSent(false)} />
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  input: { fontFamily: APP_FONT, borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.three, paddingVertical: 12, fontSize: 17 },
});
