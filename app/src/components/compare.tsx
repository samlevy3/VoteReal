import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { byTopic, extremes, majorityScore, MIN_SPLIT, type Extreme, type Score } from '@/lib/compare';
import type { HistoryItem } from '@/lib/data';
import type { Alignment } from '@/lib/types';

import { useSubjects } from './subject-filter';
import { ThemedText } from './themed-text';
import { Button, Card, Meter, SectionLabel } from './ui';

const of = (s: Score) => `${s.agreed} of ${s.total}`;
const times = (n: number) => (n === 1 ? 'once' : n === 0 ? 'never' : `${n} times`);

/** The top of My votes: how you compare with the council on votes where it split. */
export function CompareCard({ items, alignment, bodyName }: { items: HistoryItem[]; alignment: Alignment[]; bodyName: string }) {
  const m = majorityScore(items);
  const ends = extremes(alignment);
  if (m.total < MIN_SPLIT) {
    const left = MIN_SPLIT - m.total;
    return (
      <Card>
        <ThemedText type="heading">How you compare</ThemedText>
        <ThemedText themeColor="textSecondary">
          Most bills pass with everyone in favor, so we compare you on the ones that split the {bodyName}.{' '}
          {m.total ? `You've voted on ${m.total}. ` : ''}
          Vote on {left} {m.total ? 'more' : 'of those'} and your comparison starts here.
        </ThemedText>
        <Button label="Vote on split bills" style={{ marginTop: Spacing.two }} onPress={() => router.navigate({ pathname: '/', params: { split: '1' } })} />
      </Card>
    );
  }
  return (
    <Card style={{ gap: Spacing.three }}>
      <ThemedText type="heading" style={{ fontSize: 22, lineHeight: 29 }}>
        On {m.total} split votes, you {m.agreed === 0 ? 'never sided' : 'sided'} with the majority{m.agreed ? ` ${times(m.agreed)}` : ''}.
      </ThemedText>
      {ends ? (
        <View>
          <EndRow label="Closest to you" end={ends.closest} />
          <EndRow label="Furthest from you" end={ends.furthest} />
        </View>
      ) : null}
      <ThemedText type="small" themeColor="textSecondary">
        Split votes are ones where at least one member voted each way.
      </ThemedText>
    </Card>
  );
}

function EndRow({ label, end }: { label: string; end: Extreme }) {
  const first = end.members[0]!;
  const more = end.members.length - 1;
  // Tied members can have voted on different numbers of bills; then only the rate is the same.
  const sameTotal = end.members.every((m) => m.contested_compared === end.score.total);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => (more ? router.navigate('/council') : router.push({ pathname: '/member/[id]', params: { id: first.member_id } }))}
      style={({ pressed }) => [styles.end, pressed && { opacity: 0.6 }]}>
      <View style={{ flex: 1 }}>
        <ThemedText type="small" themeColor="textSecondary">
          {label}
        </ThemedText>
        <ThemedText type="smallBold" style={{ fontSize: 17 }}>
          {first.name}
          {more ? ` and ${more} ${more === 1 ? 'other' : 'others'}` : ''}
        </ThemedText>
      </View>
      <ThemedText type="smallBold">{!sameTotal ? `${Math.round((end.score.agreed / end.score.total) * 100)}%` : of(end.score)}</ThemedText>
    </Pressable>
  );
}

const FIRST = 4;

/** Where you agree and where you don't, by topic. */
export function TopicCompare({ items, repVotes, repName }: { items: HistoryItem[]; repVotes: Map<string, string>; repName: string | null }) {
  const subjects = useSubjects();
  const [all, setAll] = useState(false);
  const topics = byTopic(items, repVotes);
  if (majorityScore(items).total < MIN_SPLIT) return null; // the card above already says what's needed
  return (
    <>
      <SectionLabel>By topic</SectionLabel>
      <Card style={{ gap: Spacing.three }}>
        {topics.length ? (
          <ThemedText type="small" themeColor="textSecondary">
            How often you sided with the majority on split votes.
          </ThemedText>
        ) : (
          <ThemedText themeColor="textSecondary">Vote on {MIN_SPLIT} split bills on the same topic to see where you and the council agree.</ThemedText>
        )}
        {(all ? topics : topics.slice(0, FIRST)).map((t) => (
          <View key={t.subject} style={{ gap: Spacing.one }}>
            <View style={styles.topic}>
              <ThemedText type="smallBold" style={{ flex: 1 }}>
                {subjects.find((s) => s.id === t.subject)?.label ?? t.subject}
              </ThemedText>
              <ThemedText type="small">{of(t.majority)}</ThemedText>
            </View>
            <Meter value={t.majority.agreed / t.majority.total} />
            {repName && t.rep.total ? (
              <ThemedText type="small" themeColor="textSecondary">
                {repName} voted like you on {of(t.rep)}
              </ThemedText>
            ) : null}
          </View>
        ))}
        {!all && topics.length > FIRST ? <Button label={`Show all ${topics.length} topics`} variant="ghost" onPress={() => setAll(true)} /> : null}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  end: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 52, paddingVertical: Spacing.one },
  topic: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
});
