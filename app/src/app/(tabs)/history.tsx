import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, TextInput, View } from 'react-native';

import { OutcomePill } from '@/components/bill-card';
import { CitySwitcher } from '@/components/city-picker';
import { CompareCard, TopicCompare } from '@/components/compare';
import { useReps } from '@/components/contact-reps';
import { FilterBar, matchesFilters, NO_FILTERS, useSavedFilters } from '@/components/filters';
import { BillTags, Chip, useSubtopics } from '@/components/subject-filter';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Empty, ErrorNote, formatDate, Loading, Pill, Screen, SectionLabel } from '@/components/ui';
import { APP_FONT } from '@/constants/fonts';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { matchesQuick, matchesSearch, type QuickFilter } from '@/lib/compare';
import { fetchAlignment, fetchHistory, fetchMemberVotes, useLoad, type HistoryItem } from '@/lib/data';
import { useSession } from '@/lib/session';

const REP_LABEL: Record<string, string> = { yes: 'Yes', no: 'No', absent: 'Absent', excused: 'Excused', abstain: 'Abstained' };
const NO_VOTES = new Map<string, string>();

export default function HistoryScreen() {
  const theme = useTheme();
  const { city } = useSession();
  const cityId = city?.id;
  const { members, district, hasDistricts, districtNoun } = useReps();
  // Your own district's member. Citywide members are on the Council tab with everyone else.
  const rep = district ? (members.find((m) => m.district_id === district.id) ?? null) : null;

  const history = useLoad(async () => {
    if (!cityId) return null;
    const [items, alignment] = await Promise.all([fetchHistory(cityId), fetchAlignment(cityId).catch(() => [])]);
    return { items, alignment };
  }, cityId ?? '');
  const all = history.data?.items ?? [];
  const decidedIds = all.filter((i) => i.bills.outcome).map((i) => i.bill_id);
  const loadedRep = useLoad(
    () => (rep && decidedIds.length ? fetchMemberVotes(rep.id, decidedIds) : Promise.resolve(NO_VOTES)),
    `${rep?.id ?? ''}|${decidedIds.join()}`,
  );
  const repVotes = loadedRep.data ?? NO_VOTES;

  const [filters, setFilters] = useSavedFilters('history');
  const [picked, setPicked] = useState<QuickFilter>('all');
  const quick = picked === 'rep' && !rep ? 'all' : picked;
  const [query, setQuery] = useState('');
  const subtopicRows = useSubtopics();
  const items = all.filter((i) => matchesFilters(i.bills, filters, subtopicRows) && matchesQuick(i, quick, repVotes) && matchesSearch(i, query));
  const waiting = items.filter((i) => !i.bills.outcome);
  const decided = items.filter((i) => i.bills.outcome);
  const clear = () => {
    setFilters(NO_FILTERS);
    setPicked('all');
    setQuery('');
  };
  const options: [QuickFilter, string][] = [['all', 'All'], ...(rep ? ([['rep', 'My rep disagreed']] as [QuickFilter, string][]) : []), ['split', 'Split votes'], ['minority', 'I was in the minority']];

  return (
    <Screen keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={history.refreshing} onRefresh={history.reload} />}>
      <View>
        <ThemedText type="subtitle" accessibilityRole="header">
          My votes
        </ThemedText>
        <CitySwitcher />
      </View>
      {history.error ? <ErrorNote message={history.error} onRetry={history.reload} /> : null}
      {history.data === undefined ? (
        <Loading />
      ) : all.length === 0 ? (
        <Empty title="No votes yet" body={`Vote on ${city?.name ?? 'your city'}'s bills and they'll show up here.`}>
          <Button label="Start voting" onPress={() => router.navigate('/')} />
        </Empty>
      ) : (
        <>
          <CompareCard items={all} alignment={history.data?.alignment ?? []} bodyName={city?.body_name ?? 'council'} />
          <TopicCompare items={all} repVotes={repVotes} repName={rep?.name ?? null} />
          {hasDistricts && !district ? (
            <Card style={{ gap: Spacing.three }}>
              <ThemedText>Set your {districtNoun} to see how your own {city?.member_noun.toLowerCase() ?? 'member'} voted on each bill.</ThemedText>
              <Button label={`Find my ${districtNoun}`} variant="secondary" onPress={() => router.push('/district')} />
            </Card>
          ) : null}

          <SectionLabel>Your past votes</SectionLabel>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search your votes"
            placeholderTextColor={theme.textSecondary}
            accessibilityLabel="Search your votes"
            autoCorrect={false}
            style={[styles.search, { color: theme.text, borderColor: theme.border, backgroundColor: theme.backgroundElement }]}
          />
          <View style={styles.quick}>
            {options.map(([id, label]) => (
              <Chip key={id} label={label} selected={quick === id} onPress={() => setPicked(id)} />
            ))}
          </View>
          <FilterBar value={filters} onChange={setFilters} />
          {loadedRep.error ? <ErrorNote message="We couldn't load your member's votes." onRetry={loadedRep.reload} /> : null}

          {items.length === 0 ? (
            quick === 'rep' && loadedRep.data === undefined ? (
              <Loading />
            ) : (
              <Empty title="No votes match">
                <Button label="Show all my votes" variant="secondary" onPress={clear} />
              </Empty>
            )
          ) : null}
          {waiting.length ? <SectionLabel>Waiting on the {city?.body_name ?? 'council'}</SectionLabel> : null}
          {waiting.map((i) => (
            <Row key={i.bill_id} item={i} />
          ))}
          {decided.length ? <SectionLabel>{`Decided · ${decided.length}`}</SectionLabel> : null}
          {decided.map((i) => (
            <Row key={i.bill_id} item={i} repVote={repVotes.get(i.bill_id)} />
          ))}
        </>
      )}
    </Screen>
  );
}

function Row({ item, repVote }: { item: HistoryItem; repVote?: string }) {
  const b = item.bills;
  const counts = b.outcome && (b.yes_count || b.no_count) ? ` ${b.yes_count}–${b.no_count}` : '';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/bill/[id]', params: { id: b.id } })}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      <Card>
        <BillTags bill={b} />
        <ThemedText type="smallBold" numberOfLines={2}>
          {b.title}
        </ThemedText>
        <View style={styles.meta}>
          <Pill label={`You: ${item.vote ? 'Yes' : 'No'}`} tone={item.vote ? 'yes' : 'no'} />
          {repVote ? <Pill label={`Your rep: ${REP_LABEL[repVote] ?? 'Other'}`} tone={repVote === 'yes' ? 'yes' : repVote === 'no' ? 'no' : 'neutral'} /> : null}
          {counts ? (
            <ThemedText type="small">
              {b.outcome === 'passed' ? 'Passed' : 'Failed'}
              {counts}
            </ThemedText>
          ) : (
            <OutcomePill bill={b} />
          )}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          {b.file_number}
          {b.decided_on ? ` · ${formatDate(b.decided_on)}` : ''}
        </ThemedText>
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.two },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  search: { fontFamily: APP_FONT, fontSize: 17, minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.three },
});
