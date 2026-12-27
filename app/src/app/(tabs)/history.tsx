import { router } from 'expo-router';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { OutcomePill } from '@/components/bill-card';
import { CitySwitcher } from '@/components/city-picker';
import { FilterBar, matchesFilters, NO_FILTERS, useSavedFilters } from '@/components/filters';
import { BillTags, useSubtopics } from '@/components/subject-filter';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Empty, ErrorNote, formatDate, Loading, Pill, Screen, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { fetchHistory, useLoad, type HistoryItem } from '@/lib/data';
import { useSession } from '@/lib/session';

export default function HistoryScreen() {
  const { city } = useSession();
  const cityId = city?.id;
  const history = useLoad(() => (cityId ? fetchHistory(cityId) : Promise.resolve([])), cityId ?? '');
  const [filters, setFilters] = useSavedFilters('history');
  const subtopicRows = useSubtopics();
  const all = history.data ?? [];
  const items = all.filter((i) => matchesFilters(i.bills, filters, subtopicRows));
  const waiting = items.filter((i) => !i.bills.outcome);
  const decided = items.filter((i) => i.bills.outcome);
  const matches = decided.filter((i) => i.vote === (i.bills.outcome === 'passed')).length;

  return (
    <Screen refreshControl={<RefreshControl refreshing={history.refreshing} onRefresh={history.reload} />}>
      <View>
        <ThemedText type="subtitle" accessibilityRole="header">
          My votes
        </ThemedText>
        <CitySwitcher />
      </View>
      {all.length ? <FilterBar value={filters} onChange={setFilters} /> : null}
      {history.error ? <ErrorNote message={history.error} onRetry={history.reload} /> : null}
      {history.data === undefined ? (
        <Loading />
      ) : all.length === 0 ? (
        <Empty title="No votes yet" body={`Vote on ${city?.name ?? 'your city'}'s bills and they'll show up here.`}>
          <Button label="Start voting" onPress={() => router.navigate('/')} />
        </Empty>
      ) : items.length === 0 ? (
        <Empty title="No votes match these filters">
          <Button label="Clear filters" variant="secondary" onPress={() => setFilters(NO_FILTERS)} />
        </Empty>
      ) : (
        <>
          {decided.length ? (
            <Card>
              <ThemedText style={{ fontSize: 28, fontWeight: 700 }}>
                {Math.round((matches / decided.length) * 100)}%
              </ThemedText>
              <ThemedText themeColor="textSecondary">
                of decided bills went the way you voted ({matches} of {decided.length}).
              </ThemedText>
            </Card>
          ) : null}

          {waiting.length ? <SectionLabel>Waiting on the {city?.body_name ?? 'council'}</SectionLabel> : null}
          {waiting.map((i) => (
            <Row key={i.bill_id} item={i} />
          ))}

          {decided.length ? <SectionLabel>Decided</SectionLabel> : null}
          {decided.map((i) => (
            <Row key={i.bill_id} item={i} />
          ))}
        </>
      )}
    </Screen>
  );
}

function Row({ item }: { item: HistoryItem }) {
  const b = item.bills;
  const matched = b.outcome ? item.vote === (b.outcome === 'passed') : null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/bill/[id]', params: { id: b.id } })}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      <Card>
        <BillTags bill={b} />
        <ThemedText type="smallBold" numberOfLines={3}>
          {b.title}
        </ThemedText>
        {b.ai_summary ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
            {b.ai_summary.one_liner}
          </ThemedText>
        ) : null}
        <View style={styles.meta}>
          <Pill label={`You: ${item.vote ? 'Yes' : 'No'}`} tone={item.vote ? 'yes' : 'no'} />
          <OutcomePill bill={b} />
          {matched !== null ? (
            <ThemedText type="small" themeColor="textSecondary">
              {matched ? 'Went your way' : 'Went the other way'}
            </ThemedText>
          ) : null}
          <ThemedText type="small" themeColor="textSecondary" style={{ marginLeft: 'auto' }}>
            {b.file_number}
            {b.decided_on ? ` · ${formatDate(b.decided_on)}` : ''}
          </ThemedText>
        </View>
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.two },
});
