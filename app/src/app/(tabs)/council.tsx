import { router } from 'expo-router';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { CityPicker } from '@/components/city-picker';
import { useReps } from '@/components/contact-reps';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Card, Empty, ErrorNote, Loading, Meter, Screen, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { fetchAlignment, useLoad } from '@/lib/data';
import { useSession } from '@/lib/session';
import { ShareButton } from '@/components/share-button';
import { SITE_URL } from '@/lib/share';
import { matchOf, type Alignment } from '@/lib/types';

/** "100%" after a single shared vote says nothing, so percentages wait for a few. */
const MIN_SHARED = 3;

export default function CouncilScreen() {
  const { city } = useSession();
  const cityId = city?.id;
  const rows = useLoad(() => (cityId ? fetchAlignment(cityId) : Promise.resolve([])), cityId ?? '');
  const { district, districts, hasDistricts, districtNoun } = useReps();
  const data = rows.data ?? [];
  const districtName = (id: string | null) => districts.find((d) => d.id === id)?.name ?? null;

  // Your representatives: your district member plus everyone elected citywide.
  // In a city without districts, every member represents you.
  const isMine = (m: Alignment) =>
    m.active && (!hasDistricts || m.seat === 'at_large' || (!!district && m.district_id === district.id));
  const mine = data
    .filter(isMine)
    .sort((a, b) => Number(b.district_id === district?.id) - Number(a.district_id === district?.id) || byMatch(a, b));
  const others = data.filter((m) => m.active && !isMine(m)).sort(byMatch);
  const former = data.filter((m) => !m.active).sort(byMatch);
  const anyCompared = data.some((m) => m.compared > 0);

  return (
    <Screen refreshControl={<RefreshControl refreshing={rows.refreshing} onRefresh={rows.reload} />}>
      <View>
        <ThemedText type="subtitle" accessibilityRole="header">
          Your council
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          How often each {city?.member_noun.toLowerCase() ?? 'member'} voted the way you did, focusing on votes where the council split.
        </ThemedText>
      </View>
      <CityPicker />
      {rows.error ? <ErrorNote message={rows.error} onRetry={rows.reload} /> : null}

      {hasDistricts ? (
        <Card style={styles.districtCard}>
          <View style={{ flex: 1 }}>
            <ThemedText type="smallBold">{district ? `You're in ${district.name}` : `Which ${districtNoun} are you in?`}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {district ? 'Your representatives are listed first.' : 'Find it to see who represents you.'}
            </ThemedText>
          </View>
          <Button label={district ? 'Change' : 'Find it'} variant={district ? 'ghost' : 'primary'} onPress={() => router.push('/district')} />
        </Card>
      ) : null}

      {rows.data === undefined ? (
        <Loading />
      ) : data.length === 0 ? (
        <Empty title="No members yet" body="Council data for this city hasn't been loaded yet." />
      ) : (
        <>
          {!anyCompared ? (
            <Card>
              <ThemedText themeColor="textSecondary">
                Vote on a few decided bills (especially split votes) and your match with each member will appear here.
              </ThemedText>
            </Card>
          ) : null}
          <ShareMatches mine={mine} all={data} body={city?.body_name ?? 'council'} />
          {mine.length ? <SectionLabel>{district || !hasDistricts ? 'Your representatives' : 'Citywide members'}</SectionLabel> : null}
          {mine.map((m) => (
            <MemberRow key={m.member_id} m={m} seatLabel={m.seat === 'district' ? districtName(m.district_id) : 'Citywide'} />
          ))}
          {others.length ? <SectionLabel>Other members</SectionLabel> : null}
          {others.map((m) => (
            <MemberRow key={m.member_id} m={m} seatLabel={m.seat === 'district' ? districtName(m.district_id) : 'Citywide'} />
          ))}
          {former.length ? <SectionLabel>Former members</SectionLabel> : null}
          {former.map((m) => (
            <MemberRow key={m.member_id} m={m} seatLabel={null} />
          ))}
        </>
      )}
    </Screen>
  );
}

/**
 * "My councilmember votes like me 72% of the time." Uses your own representative when we know it,
 * otherwise your closest match. Needs a few shared votes so the number means something.
 */
function ShareMatches({ mine, all, body }: { mine: Alignment[]; all: Alignment[]; body: string }) {
  const enough = (m: Alignment) => m.active && matchOf(m).compared >= MIN_SHARED;
  const pick = mine.find(enough) ?? [...all].filter(enough).sort(byMatch)[0];
  if (!pick) return null;
  const x = matchOf(pick);
  const p = Math.round((x.agreed / x.compared) * 100);
  const who = mine.includes(pick) ? `My ${pick.seat === 'district' ? 'councilmember' : 'citywide councilmember'}, ${pick.name},` : pick.name;
  return (
    <ShareButton
      label="Share my matches"
      variant="secondary"
      message={`${who} votes like me ${p}% of the time on the ${body} (${x.compared} votes compared). Who votes like you?`}
      url={`${SITE_URL}/`}
    />
  );
}

const pct = (m: Alignment) => {
  const x = matchOf(m);
  return x.compared ? x.agreed / x.compared : -1;
};
const byMatch = (a: Alignment, b: Alignment) => pct(b) - pct(a) || a.name.localeCompare(b.name);

function MemberRow({ m, seatLabel }: { m: Alignment; seatLabel: string | null }) {
  const x = matchOf(m);
  const share = x.compared ? x.agreed / x.compared : 0;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/member/[id]', params: { id: m.member_id } })}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      <Card style={styles.row}>
        <Avatar name={m.name} />
        <View style={{ flex: 1, gap: Spacing.one }}>
          <View style={styles.titleRow}>
            <ThemedText type="smallBold" style={{ flex: 1 }}>
              {m.name}
            </ThemedText>
            {x.compared >= MIN_SHARED ? <ThemedText type="smallBold">{Math.round(share * 100)}%</ThemedText> : null}
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            {[m.title, seatLabel].filter(Boolean).join(' · ')}
          </ThemedText>
          {x.compared ? (
            <>
              {x.compared >= MIN_SHARED ? <Meter value={share} tone={share >= 0.5 ? 'yes' : 'no'} /> : null}
              <ThemedText type="small" themeColor="textSecondary">
                Agreed on {x.agreed} of {x.compared} {x.contested ? 'split votes' : x.compared === 1 ? 'vote' : 'votes'}
              </ThemedText>
            </>
          ) : (
            <ThemedText type="small" themeColor="textSecondary">
              No shared votes yet
            </ThemedText>
          )}
        </View>
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.three },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  districtCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
});
