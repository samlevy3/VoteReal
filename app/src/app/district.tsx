import * as Location from 'expo-location';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { useReps } from '@/components/contact-reps';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Loading, Screen, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { districtAt } from '@/lib/geo';
import { useSession } from '@/lib/session';

/** Pick your council district: by location (checked on the device) or from the list. */
export default function DistrictScreen() {
  const theme = useTheme();
  const { city, profile, updateProfile } = useSession();
  const { districts, members, districtNoun, loaded } = useReps();
  const [locating, setLocating] = useState(false);
  const Noun = districtNoun.charAt(0).toUpperCase() + districtNoun.slice(1);

  async function choose(id: string | null) {
    try {
      await updateProfile({ district_id: id });
      router.back();
    } catch (e) {
      Alert.alert('Could not save', (e as Error).message);
    }
  }

  async function useLocation() {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Location is off', `Pick your ${districtNoun} from the list instead.`);
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const d = districtAt(districts, pos.coords.longitude, pos.coords.latitude);
      if (!d) {
        Alert.alert(`Not in ${city?.name ?? 'this city'}`, `Your location isn't inside a ${city?.name} ${districtNoun}. Pick one from the list.`);
        return;
      }
      await choose(d.id);
    } catch (e) {
      Alert.alert('Could not get your location', (e as Error).message);
    } finally {
      setLocating(false);
    }
  }

  return (
    <Screen edges={['left', 'right']}>
      <Stack.Screen options={{ title: `Your ${districtNoun}` }} />
      <ThemedText themeColor="textSecondary">
        Your {districtNoun} decides which {city?.member_noun.toLowerCase() ?? 'member'} represents you. Your location is checked on this
        device and never saved; only the {districtNoun} you pick is.
      </ThemedText>
      {!loaded ? (
        <Loading />
      ) : !districts.length ? null : (
        <>
          <Button label={`Find my ${districtNoun} from my location`} loading={locating} onPress={useLocation} />
          <SectionLabel>Or pick one</SectionLabel>
          {districts.map((d) => {
            const rep = members.find((m) => m.district_id === d.id);
            const selected = profile?.district_id === d.id;
            return (
              <Pressable key={d.id} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => choose(d.id)}>
                <Card style={[styles.row, selected && { borderColor: theme.accent, borderWidth: 2 }]}>
                  <ThemedText type="smallBold" style={{ flex: 1 }}>
                    {d.name}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {rep?.name ?? d.rep_name ?? ''}
                  </ThemedText>
                </Card>
              </Pressable>
            );
          })}
          {profile?.district_id ? <Button label={`Clear my ${districtNoun}`} variant="ghost" onPress={() => choose(null)} /> : null}
          <View style={{ height: Spacing.three }} />
        </>
      )}
      {loaded && !districts.length ? <ThemedText type="small" themeColor="textSecondary">{Noun} boundaries haven&apos;t loaded for this city yet.</ThemedText> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
});
