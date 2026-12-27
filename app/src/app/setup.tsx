import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { CityList } from '@/components/city-picker';
import { useReps } from '@/components/contact-reps';
import { DistrictPicker } from '@/components/district-picker';
import { followCount, FollowPicker, type Follows } from '@/components/follow-picker';
import { ThemedText } from '@/components/themed-text';
import { Button, Loading, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useSession } from '@/lib/session';

/** First-time setup: where you live, then what you care about. Both can be skipped and changed later. */
export default function Setup() {
  const { profile, city, jurisdictions, updateProfile, switchCity } = useSession();
  const reps = useReps();
  const [step, setStep] = useState<'place' | 'topics'>('place');
  // Arriving from a shared bill, the city is already known.
  const params = useLocalSearchParams<{ city?: string }>();
  const [cityPicked, setCityPicked] = useState(!!params.city);
  const [picked, setPicked] = useState<Follows | null>(null);
  if (!profile || !city || !reps.loaded) return <Loading />;

  // A city with no districts, when it's the only one, has nothing to ask on the first step.
  const askPlace = reps.hasDistricts || jurisdictions.length > 1;
  const onPlace = step === 'place' && askPlace;
  const choosingCity = onPlace && jurisdictions.length > 1 && !cityPicked;
  const follows: Follows = picked ?? { notify_subjects: profile.notify_subjects, notify_impacts: profile.notify_impacts };
  const count = followCount(follows);

  function finish(f: Follows | null) {
    updateProfile({
      jurisdiction_id: city!.id,
      onboarded_at: new Date().toISOString(),
      ...(f ?? {}),
      // Only the city they settled on, not ones tapped along the way.
      // Following something also makes this city's alerts just those, once alerts are turned on.
      city_settings: {
        [city!.id]: { ...profile!.city_settings[city!.id], alerts: f && followCount(f) ? 'follow' : 'all' },
      },
    }).catch(() => {}); // the choices already apply here; setup is simply offered again next time
    router.replace('/');
  }

  const pickCity = (id: string) =>
    switchCity(id)
      .then(() => setCityPicked(true))
      .catch(() => {});

  const footer = choosingCity ? undefined : onPlace ? (
    <Button label={profile.district_id ? 'Next' : 'Skip for now'} variant={profile.district_id ? 'primary' : 'secondary'} onPress={() => setStep('topics')} />
  ) : (
    <Button label={count ? `Show my bills (${count} picked)` : 'Show me everything'} onPress={() => finish(follows)} />
  );

  return (
    <Screen topKey={choosingCity ? 'city' : onPlace ? 'place' : 'topics'} footer={footer} footerAboveTabs={false}>
      {askPlace ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
          <ThemedText type="small" themeColor="textSecondary">
            Step {onPlace ? 1 : 2} of 2
          </ThemedText>
          {!onPlace ? <Button label="Back" variant="ghost" onPress={() => setStep('place')} /> : null}
        </View>
      ) : null}
      {onPlace ? (
        <>
          <View style={{ gap: Spacing.two }}>
            <ThemedText type="subtitle" accessibilityRole="header">
              {choosingCity ? 'Where do you live?' : 'Who represents you?'}
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              {choosingCity
                ? 'Start with one city. You can add others later.'
                : reps.hasDistricts
                ? `Your ${reps.districtNoun} tells us which ${city.member_noun.toLowerCase()} to compare you with. Your location is checked on this device and never saved.`
                : `Everyone on the ${city.body_name} represents you.`}
            </ThemedText>
          </View>
          {choosingCity ? <CityList cities={jurisdictions} onPick={pickCity} /> : null}
          {!choosingCity && jurisdictions.length > 1 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <ThemedText type="heading">{city.name}</ThemedText>
              <Button label="Change city" variant="ghost" style={{ paddingHorizontal: 0 }} onPress={() => setCityPicked(false)} />
            </View>
          ) : null}
          {!choosingCity && reps.hasDistricts ? <DistrictPicker cityId={city.id} reps={reps} onPicked={() => setStep('topics')} /> : null}
        </>
      ) : (
        <>
          <View style={{ gap: Spacing.two }}>
            <ThemedText type="subtitle" accessibilityRole="header">
              What do you care about?
            </ThemedText>
            <ThemedText themeColor="textSecondary">Pick any that fit. You&apos;ll see those bills first, and can change this in Settings.</ThemedText>
          </View>
          <FollowPicker value={follows} onChange={setPicked} />
        </>
      )}
    </Screen>
  );
}
