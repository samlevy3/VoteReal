import { router, Stack, useLocalSearchParams } from 'expo-router';

import { useReps } from '@/components/contact-reps';
import { DistrictPicker } from '@/components/district-picker';
import { ThemedText } from '@/components/themed-text';
import { Loading, Screen } from '@/components/ui';
import { useSession } from '@/lib/session';

export default function DistrictScreen() {
  const { city: onScreen, jurisdictions } = useSession();
  const params = useLocalSearchParams<{ city?: string }>();
  const city = jurisdictions.find((j) => j.id === params.city) ?? onScreen;
  const reps = useReps(city?.id);
  if (!city) return <Loading />;
  return (
    <Screen edges={['left', 'right']}>
      <Stack.Screen options={{ title: `Your ${reps.districtNoun}` }} />
      <ThemedText themeColor="textSecondary">
        Your {reps.districtNoun} decides which {city.member_noun.toLowerCase()} represents you. Your location is checked on
        this device and never saved; only the {reps.districtNoun} you pick is.
      </ThemedText>
      <DistrictPicker cityId={city.id} reps={reps} onPicked={() => router.back()} />
    </Screen>
  );
}
