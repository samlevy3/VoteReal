import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Alert, RefreshControl, StyleSheet, View } from 'react-native';

import { BillCard } from '@/components/bill-card';
import { CityPicker } from '@/components/city-picker';
import { ImpactFilter, SubjectFilter, SubtopicFilter } from '@/components/subject-filter';
import { CommunityResult } from '@/components/community';
import { ContactReps } from '@/components/contact-reps';
import { agreement, TallyBar } from '@/components/roll-call';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Empty, ErrorNote, formatDate, Loading, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { castVote, fetchBill, fetchCommunity, fetchFeed, useLoad, type BillDetail } from '@/lib/data';
import { registerForPush } from '@/lib/notifications';
import { useSession } from '@/lib/session';
import type { Bill, Community } from '@/lib/types';

type Reveal = { bill: Bill; vote: boolean; detail: BillDetail | null; community?: Community };

const SPLIT = '__contested';
/** Bills per round: a short, finishable set instead of the whole backlog. */
const ROUND = 10;

export default function VoteScreen() {
  const { city, session } = useSession();
  const cityId = city?.id;
  const [filter, setFilter] = useState<string | null>(null);
  const [includeRoutine, setIncludeRoutine] = useState(false);
  const [subtopic, setSubtopic] = useState<string | null>(null);
  const [impact, setImpact] = useState<string | null>(null);
  const subject = filter === SPLIT ? null : filter;
  const feedKey = `${cityId ?? ''}|${filter ?? ''}|${subtopic ?? ''}|${impact ?? ''}|${includeRoutine}`;
  const feed = useLoad(
    () =>
      cityId
        ? fetchFeed(cityId, { subject, subtopic, impact, contestedOnly: filter === SPLIT, includeRoutine })
        : Promise.resolve([]),
    feedKey,
  );
  const filtered = !!(filter || subtopic || impact);
  const [skipped, setSkipped] = useState<string[]>([]);
  // Progress through the current round; resets when the city or filters change.
  const [round, setRound] = useState({ key: feedKey, handled: 0, end: ROUND });
  const r = round.key === feedKey ? round : { key: feedKey, handled: 0, end: ROUND };
  const advance = () => setRound({ ...r, handled: r.handled + 1 });
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const askedPush = useRef(false);

  // Skipped bills go to the back of the deck.
  const deck = useMemo(() => {
    const list = feed.data ?? [];
    return [...list.filter((b) => !skipped.includes(b.id)), ...list.filter((b) => skipped.includes(b.id))];
  }, [feed.data, skipped]);
  const current = deck[0];
  const inRound = r.handled - (r.end - ROUND);
  const roundTotal = Math.min(ROUND, inRound + deck.length);
  const roundDone = !!current && r.handled >= r.end;

  async function vote(value: boolean) {
    if (!current) return;
    setBusy(true);
    try {
      await castVote(current.id, value);
      const [detail, community] = await Promise.all([
        current.outcome ? fetchBill(current.id) : Promise.resolve(null),
        fetchCommunity([current.id]).then((m) => m.get(current.id)).catch(() => undefined),
      ]);
      setReveal({ bill: current, vote: value, detail, community });
      advance();
      feed.setData((d) => d?.filter((b) => b.id !== current.id));
      // First vote on an upcoming bill is the natural moment to offer notifications.
      if (!current.outcome && !askedPush.current && session) {
        askedPush.current = true;
        registerForPush(session.user.id).catch(() => {});
      }
    } catch (e) {
      Alert.alert('Vote not saved', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const header = (
    <View style={{ gap: Spacing.three }}>
      <View>
        <ThemedText type="subtitle" accessibilityRole="header">
          {city ? city.name : 'VoteReal'}
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          {city ? `How would you vote? Compare yourself with the ${city.body_name}.` : 'Loading…'}
        </ThemedText>
      </View>
      <CityPicker />
      <SubjectFilter
        value={filter}
        extra={[{ id: SPLIT, label: 'Split votes' }]}
        onChange={(s) => {
          setFilter(s);
          setSubtopic(null);
          setReveal(null);
        }}
      />
      {subject ? <SubtopicFilter subject={subject} value={subtopic} onChange={(s) => (setSubtopic(s), setReveal(null))} /> : null}
      <ImpactFilter value={impact} onChange={(s) => (setImpact(s), setReveal(null))} />
    </View>
  );

  return (
    <Screen refreshControl={<RefreshControl refreshing={feed.refreshing} onRefresh={feed.reload} />}>
      {header}
      {feed.error ? <ErrorNote message={feed.error} onRetry={feed.reload} /> : null}

      {reveal ? (
        <RevealPanel reveal={reveal} bodyName={city?.body_name ?? 'council'} onNext={() => setReveal(null)} />
      ) : feed.data === undefined ? (
        <Loading />
      ) : roundDone ? (
        <Empty
          title={`That's ${ROUND}. Nice work.`}
          body={`Your matches with the ${city?.body_name ?? 'council'} are updated. ${deck.length} more ${deck.length === 1 ? 'bill is' : 'bills are'} waiting whenever you want them.`}>
          <Button label="See your matches" onPress={() => router.navigate('/council')} />
          <Button
            label={`Keep going (${Math.min(ROUND, deck.length)} more)`}
            variant="secondary"
            onPress={() => setRound({ ...r, end: r.handled + ROUND })}
          />
        </Empty>
      ) : !current ? (
        <Empty
          title={filtered ? 'Nothing left here' : "You're all caught up"}
          body={filtered ? 'Try another filter, or show everything.' : "New bills show up here as they're introduced. Pull down to refresh."}>
          {filtered ? (
            <Button
              label="Show everything"
              variant="secondary"
              onPress={() => {
                setFilter(null);
                setSubtopic(null);
                setImpact(null);
              }}
            />
          ) : null}
          {!includeRoutine ? (
            <Button label="Show routine items too" variant="ghost" onPress={() => setIncludeRoutine(true)} />
          ) : null}
          <Button label="See your votes" variant="secondary" onPress={() => router.navigate('/history')} />
        </Empty>
      ) : (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            Bill {inRound + 1} of {roundTotal}
            {current.outcome ? ' · already decided, the result is hidden until you vote' : ''}
          </ThemedText>
          <BillCard bill={current} />
          <View style={styles.actions}>
            <Button label="No" variant="no" style={{ flex: 1 }} onPress={() => vote(false)} disabled={busy} accessibilityLabel="Vote no" />
            <Button label="Yes" variant="yes" style={{ flex: 1 }} onPress={() => vote(true)} disabled={busy} accessibilityLabel="Vote yes" />
          </View>
          <Button label="Skip for now" variant="ghost" onPress={() => {
              setSkipped((s) => [...s.filter((x) => x !== current.id), current.id]);
              advance();
            }} disabled={busy} />
          <Button
            label={includeRoutine ? 'Hide routine items (renamings, deadline extensions…)' : 'Show routine items too'}
            variant="ghost"
            onPress={() => setIncludeRoutine((r) => !r)}
          />
        </>
      )}
    </Screen>
  );
}

function RevealPanel({ reveal, bodyName, onNext }: { reveal: Reveal; bodyName: string; onNext: () => void }) {
  const { bill, vote, detail } = reveal;
  const you = vote ? 'Yes' : 'No';

  if (!bill.outcome) {
    return (
      <Card style={{ gap: Spacing.three }}>
        <ThemedText type="smallBold" style={{ fontSize: 18 }}>
          You voted {you}
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          The {bodyName} hasn&apos;t voted on “{bill.title}” yet. We&apos;ll let you know how it turns out.
          {bill.next_vote_label ? ` ${bill.next_vote_label}.` : ''}
        </ThemedText>
        <CommunityResult result={reveal.community} compact />
        <ContactReps bill={bill} vote={vote} />
        <Button label="Next bill" onPress={onNext} />
      </Card>
    );
  }

  const sameAsOutcome = vote === (bill.outcome === 'passed');
  const { agreed, total } = detail ? agreement(detail.councilVotes, vote) : { agreed: 0, total: 0 };
  return (
    <Card style={{ gap: Spacing.three }}>
      <ThemedText type="smallBold" style={{ fontSize: 18 }}>
        You voted {you}. The {bodyName} {bill.outcome === 'passed' ? 'passed' : 'rejected'} it.
      </ThemedText>
      <ThemedText themeColor="textSecondary">
        {sameAsOutcome ? 'You were on the winning side' : 'You were on the losing side'}
        {bill.decided_on ? ` (decided ${formatDate(bill.decided_on)})` : ''}.
        {total ? ` ${agreed} of ${total} members voted like you.` : ''}
      </ThemedText>
      {detail ? <TallyBar rows={detail.councilVotes} /> : null}
      <CommunityResult result={reveal.community} />
      <View style={styles.actions}>
        <Button
          label="See votes"
          variant="secondary"
          style={{ flex: 1 }}
          onPress={() => router.push({ pathname: '/bill/[id]', params: { id: bill.id } })}
        />
        <Button label="Next bill" style={{ flex: 1 }} onPress={onNext} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: Spacing.three },
});
