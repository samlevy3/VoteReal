import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fetchDistricts, fetchMembers, myReps } from '@/lib/data';
import { useSession } from '@/lib/session';
import type { Bill, District, Member } from '@/lib/types';

import { ThemedText } from './themed-text';
import { Avatar, Card } from './ui';

/** Members and districts for a city: the one on screen unless another is given. */
export function useReps(forCity?: string) {
  const { city, districtIn } = useSession();
  const [members, setMembers] = useState<Member[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  const [loaded, setLoaded] = useState(false);
  const cityId = forCity ?? city?.id;
  useEffect(() => {
    if (!cityId) return;
    let alive = true;
    Promise.all([fetchMembers(cityId), fetchDistricts(cityId)])
      .then(([m, d]) => alive && (setMembers(m), setDistricts(d)))
      .catch(() => {})
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, [cityId]);
  const district = districts.find((d) => !!cityId && d.id === districtIn(cityId)) ?? null;
  // "Ward 1" -> "ward", "District 5" -> "district": the city's own word for a district.
  const districtNoun = (districts[0]?.name.split(' ')[0] ?? 'district').toLowerCase();
  return { loaded, members, districts, district, districtNoun, reps: myReps(members, district?.id), hasDistricts: districts.length > 0 };
}

function emailBody(bill: Bill, vote: boolean, cityName: string, districtName: string | null) {
  const position = vote ? 'support' : 'oppose';
  return (
    `Hello,\n\nI'm a ${cityName} resident${districtName ? ` in ${districtName}` : ''}. ` +
    `I ${position} ${bill.file_number}, "${bill.title}", and I'm asking you to vote ${vote ? 'yes' : 'no'}.\n\n` +
    `Thank you,\n`
  );
}

/** One-tap email/call to the user's own representatives about a bill. The user sends it themselves. */
export function ContactReps({ bill, vote }: { bill: Bill; vote: boolean }) {
  const theme = useTheme();
  const { jurisdictions } = useSession();
  // The bill's own city, which may not be the one on screen (e.g. from a shared link).
  const city = jurisdictions.find((j) => j.id === bill.jurisdiction_id);
  const { reps, district, hasDistricts, districtNoun } = useReps(bill.jurisdiction_id);
  if (!city || bill.outcome) return null;

  const open = (url: string) => Linking.openURL(url).catch(() => {});
  const subject = encodeURIComponent(`${bill.file_number}: please vote ${vote ? 'yes' : 'no'}`);
  const body = encodeURIComponent(emailBody(bill, vote, city.name, district?.name ?? null));

  return (
    <Card style={{ gap: Spacing.three }}>
      <ThemedText type="smallBold" style={{ fontSize: 17 }}>
        Tell your {city.member_noun.toLowerCase()}s
      </ThemedText>
      {hasDistricts && !district ? (
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/district', params: { city: bill.jurisdiction_id } })} style={{ minHeight: 44, justifyContent: 'center' }}>
          <ThemedText type="linkPrimary">Find your {districtNoun} to see who represents you →</ThemedText>
        </Pressable>
      ) : null}
      {reps.slice(0, 6).map((m) => (
        <View key={m.id} style={styles.row}>
          <Avatar name={m.name} size={34} />
          <View style={{ flex: 1 }}>
            <ThemedText>{m.name}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {m.seat === 'district' ? (district && district.id === m.district_id ? `Your ${district.name} ${city.member_noun.toLowerCase()}` : 'District seat') : 'Citywide'}
            </ThemedText>
          </View>
          {m.email ? <Action label="Email" onPress={() => open(`mailto:${m.email}?subject=${subject}&body=${body}`)} color={theme.accent} /> : null}
          {m.phone ? <Action label="Call" onPress={() => open(`tel:${m.phone!.replace(/[^\d+]/g, '')}`)} color={theme.accent} /> : null}
          {!m.email && !m.phone && (m.website || city.contact_url) ? (
            <Action label="Contact" onPress={() => open((m.website ?? city.contact_url)!)} color={theme.accent} />
          ) : null}
        </View>
      ))}
      <ThemedText type="small" themeColor="textSecondary">
        Opens your own email or phone app. Open Seat never sends anything for you.
      </ThemedText>
    </Card>
  );
}

function Action({ label, onPress, color }: { label: string; onPress: () => void; color: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.action, { borderColor: color, opacity: pressed ? 0.6 : 1 }]}>
      <ThemedText type="small" style={{ color }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  action: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderRadius: 999, paddingHorizontal: 16 },
});
