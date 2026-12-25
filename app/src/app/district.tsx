import { router, Stack } from 'expo-router';

import { useReps } from '@/components/contact-reps';
import { DistrictPicker } from '@/components/district-picker';
import { ThemedText } from '@/components/themed-text';
import { Screen } from '@/components/ui';
import { useSession } from '@/lib/session';

export default function DistrictScreen() {
  const { city } = useSession();
  const reps = useReps();
  return (
    <Screen edges={['left', 'right']}>
      <Stack.Screen options={{ title: `Your ${reps.districtNoun}` }} />
      <ThemedText themeColor="textSecondary">
        Your {reps.districtNoun} decides which {city?.member_noun.toLowerCase() ?? 'member'} represents you. Your location is checked on
        this device and never saved; only the {reps.districtNoun} you pick is.
      </ThemedText>
      <DistrictPicker reps={reps} onPicked={() => router.back()} />
    </Screen>
  );
}
