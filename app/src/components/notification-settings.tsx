import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Platform, StyleSheet, Switch, View } from 'react-native';

import { followCount } from '@/components/follow-picker';
import { Chip } from '@/components/subject-filter';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { getPushState, registerForPush, unregisterPush } from '@/lib/notifications';
import type { PushState } from '@/lib/push-state';
import { useSession } from '@/lib/session';
import type { AlertMode, Profile } from '@/lib/types';

const web = Platform.OS === 'web';

function usePushState() {
  const [state, setState] = useState<PushState>();
  const refresh = useCallback(() => {
    getPushState()
      .then(setState)
      .catch(() => setState('unsupported'));
  }, []);
  useEffect(() => {
    refresh();
    // Permission can change in the device settings while the app is in the background.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);
  return { state, setState, refresh };
}

const fail = (e: unknown) => {
  const message = (e as Error).message;
  if (web) window.alert(`That didn't work. ${message}`);
  else Alert.alert("That didn't work", message);
};

export function NotificationSettings() {
  const { profile, session, city, updateProfile } = useSession();
  const { state, setState, refresh } = usePushState();
  const [busy, setBusy] = useState(false);
  if (!state || !profile || !session) return null;

  async function turn(on: boolean) {
    setBusy(true);
    try {
      if (on) {
        const next = await registerForPush(session!.user.id);
        setState(next);
        // Nothing chosen for any city yet: start with the one they're looking at.
        const settings = profile!.city_settings;
        if (next === 'on' && city && !Object.values(settings).some((c) => c.alerts))
          await updateProfile({ city_settings: { ...settings, [city.id]: { ...settings[city.id], alerts: followCount(profile!) ? 'follow' : 'all' } } });
      } else {
        await unregisterPush();
        refresh();
      }
    } catch (e) {
      fail(e);
      refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SectionLabel>Notifications</SectionLabel>
      <Card style={{ gap: Spacing.three }}>
        {state === 'needs-install' ? <InstallSteps /> : null}
        {state === 'off' ? (
          <>
            <ThemedText>Hear about new bills, upcoming votes and results. Pick what you want below.</ThemedText>
            <Button label="Turn on notifications" loading={busy} onPress={() => turn(true)} />
          </>
        ) : null}
        {state === 'on' ? (
          web ? (
            <ToggleRow label="Notifications on this device" value onChange={() => turn(false)} disabled={busy} />
          ) : (
            <ThemedText>Notifications are on for this device.</ThemedText>
          )
        ) : null}
        {state === 'denied' ? (
          <>
            <ThemedText>
              {web
                ? 'Notifications are blocked for Open Seat. Allow them in your browser or phone settings, then come back here.'
                : 'Notifications are off for Open Seat in your phone settings.'}
            </ThemedText>
            {!web ? <Button label="Open settings" variant="secondary" onPress={() => Linking.openSettings()} /> : null}
          </>
        ) : null}
        {state === 'not-configured' ? <ThemedText themeColor="textSecondary">Notifications aren&apos;t available yet. Check back soon.</ThemedText> : null}
        {state === 'unsupported' ? <ThemedText themeColor="textSecondary">This browser can&apos;t show notifications.</ThemedText> : null}
      </Card>
      {state === 'on' || state === 'off' ? <Preferences profile={profile} dim={state === 'off'} /> : null}
    </>
  );
}

/** iPhone only allows notifications from Home Screen apps, which also keep their own sign-in. */
function InstallSteps() {
  const { isAnonymous } = useSession();
  const steps = [
    isAnonymous ? 'Sign in with Google under Account, below. The Home Screen app starts fresh, and signing in there brings your votes over.' : null,
    'Tap the Share button in Safari, then “Add to Home Screen”.',
    'Open Open Seat from your Home Screen and sign in with the same account.',
    'Come back to Settings there and tap “Turn on notifications”.',
  ].filter((s): s is string => !!s);
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText>On iPhone, notifications work once Open Seat is on your Home Screen:</ThemedText>
      {steps.map((s, i) => (
        <View key={s} style={styles.step}>
          <ThemedText themeColor="textSecondary">{i + 1}.</ThemedText>
          <ThemedText style={{ flex: 1 }}>{s}</ThemedText>
        </View>
      ))}
    </View>
  );
}

type Patch = Partial<Pick<Profile, 'city_settings' | 'notify_decided' | 'notify_upcoming'>>;

function Preferences({ profile, dim }: { profile: Profile; dim: boolean }) {
  const { updateProfile, city, jurisdictions } = useSession();
  const following = followCount(profile) > 0;
  const modeOf = (id: string): AlertMode => profile.city_settings[id]?.alerts ?? 'none';

  const save = (patch: Patch) => updateProfile(patch).catch(fail);
  const choose = (id: string, alerts: AlertMode) =>
    save({ city_settings: { ...profile.city_settings, [id]: { ...profile.city_settings[id], alerts } } });

  const modes: [AlertMode, string][] = [
    ['all', 'Every bill'],
    ['follow', 'What I follow'],
    ['none', 'None'],
  ];
  // The city on screen first; the rest keep their usual order.
  const cities = [...jurisdictions].sort((a, b) => Number(b.id === city?.id) - Number(a.id === city?.id));

  return (
    <Card style={{ gap: Spacing.three }}>
      {dim ? (
        <ThemedText type="small" themeColor="textSecondary">
          These apply once notifications are on.
        </ThemedText>
      ) : null}
      <View style={{ gap: Spacing.three }}>
        <ThemedText type="smallBold">New bills</ThemedText>
        {cities.map((c) => (
          <View key={c.id} style={{ gap: Spacing.two }}>
            <ThemedText>{c.name}</ThemedText>
            <View style={styles.wrap}>
              {modes.map(([id, label]) => (
                <Chip key={id} label={label} selected={modeOf(c.id) === id} onPress={() => choose(c.id, id)} a11y={`New bill alerts for ${c.name}: ${label}`} />
              ))}
            </View>
          </View>
        ))}
      </View>
      {!following && cities.some((c) => modeOf(c.id) === 'follow') ? (
        <ThemedText type="small" themeColor="textSecondary">
          Pick at least one thing under “What I follow” to get these.
        </ThemedText>
      ) : null}
      <View>
        <ThemedText type="smallBold">Bills I voted on, in any city</ThemedText>
        <ToggleRow label="A council vote is coming up" value={profile.notify_upcoming} onChange={(v) => save({ notify_upcoming: v })} />
        <ToggleRow label="The council has decided" value={profile.notify_decided} onChange={(v) => save({ notify_decided: v })} />
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        We check twice a day and don&apos;t send at night. Several new bills arrive as one alert.
      </ThemedText>
    </Card>
  );
}

function ToggleRow({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <View style={styles.toggle}>
      <ThemedText style={{ flex: 1 }}>{label}</ThemedText>
      <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={label} />
    </View>
  );
}

/** End of a round: a quiet way into notifications for people who haven't set them up. */
export function NotifyNudge() {
  const { state } = usePushState();
  if (state !== 'off' && state !== 'needs-install') return null;
  return <Button label="Get told when these are decided" variant="ghost" onPress={() => router.navigate('/settings')} />;
}

const styles = StyleSheet.create({
  toggle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.two },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  step: { flexDirection: 'row', gap: Spacing.two },
});
