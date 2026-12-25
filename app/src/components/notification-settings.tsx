import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Platform, StyleSheet, Switch, View } from 'react-native';

import { Chip, useImpacts, useSubjects } from '@/components/subject-filter';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { getPushState, registerForPush, unregisterPush } from '@/lib/notifications';
import type { PushState } from '@/lib/push-state';
import { useSession } from '@/lib/session';
import type { Profile } from '@/lib/types';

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
  const { profile, session } = useSession();
  const { state, setState, refresh } = usePushState();
  const [busy, setBusy] = useState(false);
  if (!state || !profile || !session) return null;

  async function turn(on: boolean) {
    setBusy(true);
    try {
      if (on) setState(await registerForPush(session!.user.id));
      else {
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
                ? 'Notifications are blocked for VoteReal. Allow them in your browser or phone settings, then come back here.'
                : 'Notifications are off for VoteReal in your phone settings.'}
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
    'Open VoteReal from your Home Screen and sign in with the same account.',
    'Come back to Settings there and tap “Turn on notifications”.',
  ].filter((s): s is string => !!s);
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText>On iPhone, notifications work once VoteReal is on your Home Screen:</ThemedText>
      {steps.map((s, i) => (
        <View key={s} style={styles.step}>
          <ThemedText themeColor="textSecondary">{i + 1}.</ThemedText>
          <ThemedText style={{ flex: 1 }}>{s}</ThemedText>
        </View>
      ))}
    </View>
  );
}

type Mode = 'all' | 'follow' | 'none';
type Patch = Partial<Pick<Profile, 'notify_new' | 'notify_decided' | 'notify_upcoming' | 'notify_impacts' | 'notify_subjects'>>;

function Preferences({ profile, dim }: { profile: Profile; dim: boolean }) {
  const { updateProfile, city } = useSession();
  const subjects = useSubjects();
  const impacts = useImpacts();
  const following = profile.notify_subjects.length + profile.notify_impacts.length;
  // "Follow" with nothing picked yet looks the same as "none" once saved, so remember the choice while here.
  const [picking, setPicking] = useState(false);
  const mode: Mode = profile.notify_new ? 'all' : following || picking ? 'follow' : 'none';

  const save = (patch: Patch) => updateProfile(patch).catch(fail);
  const choose = (m: Mode) => {
    setPicking(m === 'follow');
    if (m === 'all') save({ notify_new: true });
    else if (m === 'follow') save({ notify_new: false });
    else save({ notify_new: false, notify_subjects: [], notify_impacts: [] });
  };
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const pick = (patch: Patch) => {
    setPicking(true);
    save(patch);
  };

  const modes: [Mode, string][] = [
    ['all', 'Every new bill'],
    ['follow', 'Only what I follow'],
    ['none', 'None'],
  ];

  return (
    <Card style={{ gap: Spacing.three }}>
      {dim ? (
        <ThemedText type="small" themeColor="textSecondary">
          These apply once notifications are on.
        </ThemedText>
      ) : null}
      <View style={{ gap: Spacing.two }}>
        <ThemedText type="smallBold">New bills in {city?.name ?? 'my city'}</ThemedText>
        <View style={styles.wrap}>
          {modes.map(([id, label]) => (
            <Chip key={id} label={label} selected={mode === id} onPress={() => choose(id)} a11y={`New bill alerts: ${label}`} />
          ))}
        </View>
      </View>
      {mode === 'follow' ? (
        <>
          <Picker title="Topics" options={subjects} selected={profile.notify_subjects} onToggle={(id) => pick({ notify_subjects: flip(profile.notify_subjects, id) })} />
          <Picker title="Who it affects" options={impacts} selected={profile.notify_impacts} onToggle={(id) => pick({ notify_impacts: flip(profile.notify_impacts, id) })} />
          {!following ? (
            <ThemedText type="small" themeColor="textSecondary">
              Pick at least one to get alerts about new bills.
            </ThemedText>
          ) : null}
        </>
      ) : null}
      <View>
        <ThemedText type="smallBold">Bills I voted on</ThemedText>
        <ToggleRow label="A council vote is coming up" value={profile.notify_upcoming} onChange={(v) => save({ notify_upcoming: v })} />
        <ToggleRow label="The council has decided" value={profile.notify_decided} onChange={(v) => save({ notify_decided: v })} />
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        We check twice a day and don&apos;t send at night. Several new bills arrive as one alert.
      </ThemedText>
    </Card>
  );
}

function Picker({ title, options, selected, onToggle }: { title: string; options: { id: string; label: string }[]; selected: string[]; onToggle: (id: string) => void }) {
  if (!options.length) return null;
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="small" themeColor="textSecondary">
        {title}
      </ThemedText>
      <View style={styles.wrap}>
        {options.map((o) => {
          const on = selected.includes(o.id);
          return <Chip key={o.id} label={o.label} selected={on} a11y={`${on ? 'Stop following' : 'Follow'} ${o.label}`} onPress={() => onToggle(o.id)} />;
        })}
      </View>
    </View>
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
