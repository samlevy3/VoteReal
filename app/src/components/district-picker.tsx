import * as Location from 'expo-location';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useReps } from '@/components/contact-reps';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Loading, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { districtAt } from '@/lib/geo';
import { useSession } from '@/lib/session';

/** Pick your council district: by location (checked on the device) or from the list. */
export function DistrictPicker({ cityId, reps, onPicked }: { cityId: string; reps: ReturnType<typeof useReps>; onPicked: () => void }) {
  const theme = useTheme();
  const { jurisdictions, districtIn, setDistrict } = useSession();
  const city = jurisdictions.find((j) => j.id === cityId);
  const current = districtIn(cityId);
  const { districts, members, districtNoun, loaded } = reps;
  const [locating, setLocating] = useState(false);
  // Shown in the page: Alert does nothing on the web.
  const [problem, setProblem] = useState<string | null>(null);

  async function choose(id: string | null) {
    try {
      await setDistrict(cityId, id);
      onPicked();
    } catch (e) {
      setProblem(`That didn't save. ${(e as Error).message}`);
    }
  }

  async function findMe() {
    setLocating(true);
    setProblem(null);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') return setProblem(`Location is off. Pick your ${districtNoun} from the list instead.`);
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const d = districtAt(districts, pos.coords.longitude, pos.coords.latitude);
      if (!d) return setProblem(`You don't seem to be in ${city?.name ?? 'this city'} right now. Pick your ${districtNoun} from the list.`);
      await choose(d.id);
    } catch {
      setProblem(`We couldn't get your location. Pick your ${districtNoun} from the list instead.`);
    } finally {
      setLocating(false);
    }
  }

  if (!loaded) return <Loading />;
  if (!districts.length) {
    return (
      <ThemedText type="small" themeColor="textSecondary">
        {districtNoun.charAt(0).toUpperCase() + districtNoun.slice(1)} boundaries haven&apos;t loaded for this city yet.
      </ThemedText>
    );
  }
  return (
    <>
      <Button label={`Find my ${districtNoun} from my location`} loading={locating} onPress={findMe} />
      {problem ? (
        <ThemedText type="small" style={{ color: theme.no }} accessibilityLiveRegion="polite">
          {problem}
        </ThemedText>
      ) : null}
      <SectionLabel>Or pick one</SectionLabel>
      {districts.map((d) => {
        const rep = members.find((m) => m.district_id === d.id);
        const selected = current === d.id;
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
      {current ? <Button label={`Clear my ${districtNoun}`} variant="ghost" onPress={() => choose(null)} /> : null}
      <View style={{ height: Spacing.three }} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
});
