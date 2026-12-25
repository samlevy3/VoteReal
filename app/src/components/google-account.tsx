import { useEffect, useState } from 'react';
import { Alert, Platform } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Card } from '@/components/ui';
import { ALREADY_USED, confirmAction, continueWithGoogle, GoogleAuthError, takeRedirectError } from '@/lib/google';

const notify = (title: string, message: string) =>
  Platform.OS === 'web' ? window.alert(`${title}\n\n${message}`) : Alert.alert(title, message);

/** For anonymous users: attach Google so their votes follow them, or sign in to an account they already saved. */
export function SaveWithGoogle() {
  const [busy, setBusy] = useState(false);

  async function handle(err: unknown) {
    if (err instanceof GoogleAuthError && err.code === ALREADY_USED) {
      const ok = await confirmAction(
        'That Google account already has Open Seat votes',
        'Sign in to it instead? Votes you made here without signing in won’t carry over.',
        'Sign in',
      );
      if (ok) await run('signIn');
    } else if (err) {
      notify('Google sign-in didn’t finish', (err as Error).message);
    }
  }

  async function run(mode: 'link' | 'signIn') {
    setBusy(true);
    try {
      await continueWithGoogle(mode);
    } catch (e) {
      await handle(e);
    } finally {
      setBusy(false);
    }
  }

  // Coming back from Google on the web: surface any error it reported.
  useEffect(() => {
    const err = takeRedirectError();
    if (err) handle(err);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Card>
      <ThemedText themeColor="textSecondary">
        Your votes are saved to this {Platform.OS === 'web' ? 'browser' : 'device'} only. Save them to your Google account to keep
        them if you clear your browser or switch devices.
      </ThemedText>
      <Button label="Save my votes with Google" onPress={() => run('link')} disabled={busy} />
      <Button label="Already saved? Sign in with Google" variant="ghost" onPress={() => run('signIn')} disabled={busy} />
    </Card>
  );
}
