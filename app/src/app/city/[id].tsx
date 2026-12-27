import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useReps } from '@/components/contact-reps';
import { followCount } from '@/components/follow-picker';
import { Chip } from '@/components/subject-filter';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Empty, ErrorNote, Loading, Screen, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useSession } from '@/lib/session';
import { ALERT_LABELS, type AlertMode } from '@/lib/types';

const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

/** Everything that's set per city. */
export default function CityScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile, jurisdictions, myCities, updateProfile, switchCity, removeCity } = useSession();
  const { loaded, district, reps, hasDistricts, districtNoun } = useReps(id);
  const [problem, setProblem] = useState<string | null>(null);
  const city = jurisdictions.find((j) => j.id === id);
  if (!profile || !jurisdictions.length) return <Loading />;
  if (!city) return <Empty title="We don't cover this city yet"><Button label="Back to settings" onPress={back} /></Empty>;

  const mode: AlertMode = profile.city_settings[id]?.alerts ?? 'none';
  const attempt = (work: Promise<void>) => {
    setProblem(null);
    return work.then(() => true).catch((e) => {
      setProblem(`That didn't save. ${(e as Error).message}`);
      return false;
    });
  };
  const mine = district ? reps.find((m) => m.district_id === district.id) : undefined;

  return (
    <Screen edges={['left', 'right']}>
      <Stack.Screen options={{ title: '' }} />
      <ThemedText type="subtitle" accessibilityRole="header">
        {city.name}
      </ThemedText>
      {problem ? <ErrorNote message={problem} /> : null}

      {hasDistricts || !loaded ? (
        <>
          <SectionLabel>Your {districtNoun}</SectionLabel>
          <Card style={styles.row}>
            <View style={{ flex: 1 }}>
              <ThemedText type="smallBold" style={{ fontSize: 17 }}>
                {!loaded ? ' ' : (district?.name ?? 'Not set')}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {mine ? `${mine.name} represents you.` : `Find it to see who represents you.`}
              </ThemedText>
            </View>
            <Button label={district ? 'Change' : 'Find it'} variant={district ? 'ghost' : 'secondary'} onPress={() => router.push({ pathname: '/district', params: { city: id } })} />
          </Card>
        </>
      ) : null}

      <SectionLabel>Alerts about new bills</SectionLabel>
      <Card style={{ gap: Spacing.three }}>
        <View style={styles.wrap}>
          {(['all', 'follow', 'none'] as const).map((m) => (
            <Chip
              key={m}
              label={ALERT_LABELS[m]}
              selected={mode === m}
              a11y={`New bill alerts for ${city.name}: ${ALERT_LABELS[m]}`}
              onPress={() => attempt(updateProfile({ city_settings: { ...profile.city_settings, [id]: { ...profile.city_settings[id], alerts: m } } }))}
            />
          ))}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          {mode === 'follow' && !followCount(profile)
            ? 'Pick at least one thing under “What I follow” in Settings to get these.'
            : 'These arrive on devices where notifications are turned on in Settings.'}
        </ThemedText>
      </Card>

      <Button
        label={`Vote on ${city.name} bills`}
        onPress={() => attempt(switchCity(id)).then((ok) => ok && router.navigate('/'))}
      />
      {myCities.length > 1 && myCities.includes(city) ? (
        <>
          <Button label={`Remove ${city.name}`} variant="ghost" onPress={() => attempt(removeCity(id)).then((ok) => ok && back())} />
          <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
            Removing a city stops its new-bill alerts. Your votes there are kept.
          </ThemedText>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
