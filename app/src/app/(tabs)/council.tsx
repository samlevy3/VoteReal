import { RefreshControl, StyleSheet, View } from 'react-native';

import { CityPicker } from '@/components/city-picker';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Card, Empty, ErrorNote, Loading, Meter, Screen, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { fetchAlignment, useLoad } from '@/lib/data';
import { useSession } from '@/lib/session';
import type { Alignment } from '@/lib/types';

export default function CouncilScreen() {
  const { city } = useSession();
  const cityId = city?.id;
  const rows = useLoad(() => (cityId ? fetchAlignment(cityId) : Promise.resolve([])), cityId ?? '');
  const data = rows.data ?? [];
  const current = data.filter((m) => m.active).sort(byAgreement);
  const former = data.filter((m) => !m.active).sort(byAgreement);
  const anyCompared = data.some((m) => m.compared > 0);

  return (
    <Screen refreshControl={<RefreshControl refreshing={rows.refreshing} onRefresh={rows.reload} />}>
      <View>
        <ThemedText type="subtitle" accessibilityRole="header">
          Your council
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          How often each {city?.member_noun.toLowerCase() ?? 'member'} voted the way you did on decided bills.
        </ThemedText>
      </View>
      <CityPicker />
      {rows.error ? <ErrorNote message={rows.error} onRetry={rows.reload} /> : null}
      {rows.data === undefined ? (
        <Loading />
      ) : data.length === 0 ? (
        <Empty title="No members yet" body="Council data for this city hasn't been loaded yet." />
      ) : (
        <>
          {!anyCompared ? (
            <Card>
              <ThemedText themeColor="textSecondary">
                Vote on a few decided bills and your match with each member will appear here.
              </ThemedText>
            </Card>
          ) : null}
          {current.map((m) => (
            <MemberRow key={m.member_id} m={m} />
          ))}
          {former.length ? <SectionLabel>Former members</SectionLabel> : null}
          {former.map((m) => (
            <MemberRow key={m.member_id} m={m} />
          ))}
        </>
      )}
    </Screen>
  );
}

const pct = (m: Alignment) => (m.compared ? m.agreed / m.compared : -1);
const byAgreement = (a: Alignment, b: Alignment) => pct(b) - pct(a) || a.name.localeCompare(b.name);

function MemberRow({ m }: { m: Alignment }) {
  const share = m.compared ? m.agreed / m.compared : 0;
  return (
    <Card style={styles.row}>
      <Avatar name={m.name} />
      <View style={{ flex: 1, gap: Spacing.one }}>
        <View style={styles.titleRow}>
          <ThemedText type="smallBold" style={{ flex: 1 }}>
            {m.name}
          </ThemedText>
          {m.compared ? <ThemedText type="smallBold">{Math.round(share * 100)}%</ThemedText> : null}
        </View>
        {m.title ? (
          <ThemedText type="small" themeColor="textSecondary">
            {m.title}
          </ThemedText>
        ) : null}
        {m.compared ? (
          <>
            <Meter value={share} tone={share >= 0.5 ? 'yes' : 'no'} />
            <ThemedText type="small" themeColor="textSecondary">
              Agreed with you on {m.agreed} of {m.compared} {m.compared === 1 ? 'vote' : 'votes'}
            </ThemedText>
          </>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            No shared votes yet
          </ThemedText>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.three },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
});
