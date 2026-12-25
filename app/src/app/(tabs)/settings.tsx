import { useState } from 'react';
import { Alert, Platform, StyleSheet, Switch, TextInput, View } from 'react-native';

import { CityPicker } from '@/components/city-picker';
import { SaveWithGoogle } from '@/components/google-account';
import { Chip, useImpacts } from '@/components/subject-filter';
import { ExternalLink } from '@/components/external-link';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Screen, SectionLabel } from '@/components/ui';
import { APP_FONT } from '@/constants/fonts';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { registerForPush } from '@/lib/notifications';
import { useSession } from '@/lib/session';
import { confirmAction, googleAuthEnabled } from '@/lib/google';
import { emailAuthEnabled } from '@/lib/supabase';

export default function SettingsScreen() {
  const { profile, updateProfile, session, isAnonymous, signOut, jurisdictions } = useSession();

  async function toggle(key: 'notify_new' | 'notify_decided', value: boolean) {
    try {
      await updateProfile({ [key]: value });
      if (value && session) {
        const status = await registerForPush(session.user.id);
        if (status === 'denied') Alert.alert('Notifications are off', 'Turn on notifications for VoteReal in your device settings.');
      }
    } catch (e) {
      Alert.alert('Could not save', (e as Error).message);
    }
  }

  async function followGroups(next: string[]) {
    try {
      await updateProfile({ notify_impacts: next });
      if (next.length && session) await registerForPush(session.user.id);
    } catch (e) {
      Alert.alert('Could not save', (e as Error).message);
    }
  }

  return (
    <Screen keyboardShouldPersistTaps="handled">
      <ThemedText type="subtitle" accessibilityRole="header">
        Settings
      </ThemedText>

      {jurisdictions.length > 1 ? <SectionLabel>City</SectionLabel> : null}
      <CityPicker />

      {Platform.OS !== 'web' ? (
        <>
          <SectionLabel>Notifications</SectionLabel>
          <Card>
            <ToggleRow
              label="All new bills in my city"
              value={profile?.notify_new ?? true}
              onChange={(v) => toggle('notify_new', v)}
            />
            {profile && !profile.notify_new ? <FollowGroups selected={profile.notify_impacts ?? []} onChange={followGroups} /> : null}
            <ToggleRow
              label="When a bill I voted on is decided"
              value={profile?.notify_decided ?? true}
              onChange={(v) => toggle('notify_decided', v)}
            />
          </Card>
        </>
      ) : null}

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
          VoteReal is not affiliated with any government. Your votes are private and are not official.
        </ThemedText>
      </Card>
    </Screen>
  );
}

function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.toggle}>
      <ThemedText style={{ flex: 1 }}>{label}</ThemedText>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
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
  toggle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.one },
  input: { fontFamily: APP_FONT, borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.three, paddingVertical: 12, fontSize: 17 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});

/** Multi-select: get alerts only for new bills that affect these groups. */
function FollowGroups({ selected, onChange }: { selected: string[]; onChange: (ids: string[]) => void }) {
  const impacts = useImpacts();
  if (!impacts.length) return null;
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="small" themeColor="textSecondary">
        Instead, tell me about new bills that affect:
      </ThemedText>
      <View style={styles.wrap}>
        {impacts.map((i) => {
          const on = selected.includes(i.id);
          return (
            <Chip
              key={i.id}
              label={i.label}
              selected={on}
              a11y={`${on ? 'Stop following' : 'Follow'} bills affecting ${i.label}`}
              onPress={() => onChange(on ? selected.filter((x) => x !== i.id) : [...selected, i.id])}
            />
          );
        })}
      </View>
    </View>
  );
}
