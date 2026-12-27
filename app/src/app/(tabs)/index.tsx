import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, RefreshControl, StyleSheet, View } from 'react-native';

import { BillCard } from '@/components/bill-card';
import { CitySwitcher } from '@/components/city-picker';
import { FilterBar, filterCount, NO_FILTERS, topicQuery, useSavedFilters, type Filters } from '@/components/filters';
import { useSubtopics } from '@/components/subject-filter';
import { CommunityResult, VoteCount } from '@/components/community';
import { isFollowed } from '@/components/follow-picker';
import { NotifyNudge } from '@/components/notification-settings';
import { ShareButton } from '@/components/share-button';
import { billUrl } from '@/lib/share';
import { ContactReps } from '@/components/contact-reps';
import { agreement, Tally } from '@/components/roll-call';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Empty, ErrorNote, formatDate, Loading, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { castVote, fetchBill, fetchCommunity, fetchFeed, useLoad, type BillDetail } from '@/lib/data';
import { registerForPush } from '@/lib/notifications';
import { continueWithGoogle, googleAuthEnabled } from '@/lib/google';
import { pendingLink } from '@/lib/pending-link';
import { useSession } from '@/lib/session';
import type { Bill, Community } from '@/lib/types';

type Reveal = { bill: Bill; vote: boolean; detail: BillDetail | null; community?: Community };

/** Bills per round: a short, finishable set instead of the whole backlog. */
const ROUND = 10;

export default function VoteScreen() {
  const { city, session, profile, profileLoaded, isAnonymous, jurisdictions, switchCity } = useSession();
  // An alert about several bills opens /?city=…, which may not be the city last on screen.
  const { city: linked, split } = useLocalSearchParams<{ city?: string; split?: string }>();
  const ready = !!profile && jurisdictions.length > 0;
  useEffect(() => {
    if (!linked || !ready) return;
    router.setParams({ city: undefined }); // once only, so picking another city afterwards sticks
    if (jurisdictions.some((j) => j.id === linked)) switchCity(linked).catch(() => {});
  }, [linked, ready, jurisdictions, switchCity]);
  const cityId = city?.id;
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [filters, setFiltersState] = useSavedFilters('vote');
  const subtopicRows = useSubtopics();
  const topics = topicQuery(filters, subtopicRows);
  const feedKey = `${cityId ?? ''}|${JSON.stringify(topics)}|${filters.impacts.join()}|${filters.split}|${filters.routine}`;
  const feed = useLoad(
    () =>
      cityId
        ? fetchFeed(cityId, { ...topics, impacts: filters.impacts, contestedOnly: filters.split, includeRoutine: filters.routine })
        : Promise.resolve([]),
    feedKey,
  );
  const filtered = filterCount(filters) > 0;
  const setFilters = (f: Filters) => {
    setFiltersState(f);
    setReveal(null);
  };
  // "Vote on split bills" on My votes opens /?split=1. It's the ordinary filter, so it shows as on and can be removed.
  const applyFilters = useRef(setFilters);
  useEffect(() => {
    applyFilters.current = setFilters;
  });
  useEffect(() => {
    if (!split || !ready) return;
    router.setParams({ split: undefined });
    applyFilters.current({ ...NO_FILTERS, split: true });
  }, [split, ready]);
  const [skipped, setSkipped] = useState<string[]>([]);
  // Progress through the current round; resets when the city or filters change.
  const [round, setRound] = useState({ key: feedKey, handled: 0, end: ROUND });
  const r = round.key === feedKey ? round : { key: feedKey, handled: 0, end: ROUND };
  const advance = () => setRound({ ...r, handled: r.handled + 1 });
  const [busy, setBusy] = useState(false);
  const askedPush = useRef(false);

  // Skipped bills go to the back of the deck.
  const deck = useMemo(() => {
    const all = feed.data ?? [];
    // What they follow comes first; the order within each part stays the same.
    const mine = profile ? all.filter((b) => isFollowed(b, profile)) : [];
    const list = mine.length ? [...mine, ...all.filter((b) => !mine.includes(b))] : all;
    return [...list.filter((b) => !skipped.includes(b.id)), ...list.filter((b) => skipped.includes(b.id))];
  }, [feed.data, skipped, profile]);
  const current = deck[0];
  const tally = useLoad(
    () => (current ? fetchCommunity([current.id]).then((m) => m.get(current.id)) : Promise.resolve(undefined)),
    current?.id ?? '',
  );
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
      // (On the web, asking unprompted is unwelcome: it's offered at the end of a round instead.)
      if (Platform.OS !== 'web' && !current.outcome && !askedPush.current && session) {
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
      <CitySwitcher title />
      <FilterBar value={filters} onChange={setFilters} voteOptions />
    </View>
  );

  // Yes and No stay in reach however long the bill is.
  const voting = !reveal && feed.data !== undefined && !roundDone && !!current;
  const voteBar = voting ? (
    <View style={styles.actions}>
      <Button label="No" variant="no" style={{ flex: 1 }} onPress={() => vote(false)} disabled={busy} accessibilityLabel="Vote no" />
      <Button
        label="Skip"
        variant="ghost"
        style={{ paddingHorizontal: Spacing.three }}
        onPress={() => {
          setSkipped((list) => [...list.filter((x) => x !== current.id), current.id]);
          advance();
        }}
        disabled={busy}
      />
      <Button label="Yes" variant="yes" style={{ flex: 1 }} onPress={() => vote(true)} disabled={busy} accessibilityLabel="Vote yes" />
    </View>
  ) : undefined;

  if (!profileLoaded || (profile && !profile.onboarded_at && pendingLink())) return <Loading />;
  if (profile && !profile.onboarded_at) return <Redirect href="/setup" />;

  return (
    // topKey, not key: remounting would close the filter menu while someone is using it.
    <Screen topKey={voting ? current.id : 'idle'} footer={voteBar} refreshControl={<RefreshControl refreshing={feed.refreshing} onRefresh={feed.reload} />}>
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
          {isAnonymous && googleAuthEnabled ? (
            <Button label="Save my votes with Google" variant="ghost" onPress={() => continueWithGoogle('link').catch(() => router.navigate('/settings'))} />
          ) : null}
          <NotifyNudge />
        </Empty>
      ) : !current ? (
        <Empty
          title={filtered ? 'Nothing left here' : "You're all caught up"}
          body={filtered ? 'Try another filter, or show everything.' : "New bills show up here as they're introduced. Pull down to refresh."}>
          {filtered ? (
            <Button label="Clear filters" variant="secondary" onPress={() => setFilters(NO_FILTERS)} />
          ) : null}
          {!filters.routine ? (
            <Button label="Show routine items too" variant="ghost" onPress={() => setFilters({ ...filters, routine: true })} />
          ) : null}
          <Button label="See your votes" variant="secondary" onPress={() => router.navigate('/history')} />
        </Empty>
      ) : (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            Bill {inRound + 1} of {roundTotal}
            {profile && isFollowed(current, profile) ? ' · something you follow' : ''}
            {current.outcome ? ' · already decided, the result is hidden until you vote' : ''}
          </ThemedText>
          <BillCard key={current.id} bill={current} />
          <VoteCount result={tally.data} />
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
        <ThemedText type="heading" style={{ fontSize: 23, lineHeight: 29 }}>
          You voted {you}
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          The {bodyName} hasn&apos;t voted on “{bill.title}” yet.{' '}
          {Platform.OS === 'web' ? 'Check My votes later to see how it turns out.' : "We'll let you know how it turns out."}
          {bill.next_vote_label ? ` ${bill.next_vote_label}.` : ''}
        </ThemedText>
        <CommunityResult result={reveal.community} compact />
        <ContactReps bill={bill} vote={vote} />
        <Button label="Next bill" onPress={onNext} />
        <ShareButton label="Ask a friend how they’d vote" message={`How would you vote on “${bill.title}”?`} url={billUrl(bill.id)} />
      </Card>
    );
  }

  const sameAsOutcome = vote === (bill.outcome === 'passed');
  const { agreed, total } = detail ? agreement(detail.councilVotes, vote) : { agreed: 0, total: 0 };
  return (
    <Card style={{ gap: Spacing.three }}>
      <ThemedText type="heading" style={{ fontSize: 23, lineHeight: 29 }}>
        You voted {you}. The {bodyName} {bill.outcome === 'passed' ? 'passed' : 'rejected'} it.
      </ThemedText>
      <ThemedText themeColor="textSecondary">
        {sameAsOutcome ? 'You were on the winning side' : 'You were on the losing side'}
        {bill.decided_on ? ` (decided ${formatDate(bill.decided_on)})` : ''}.
        {total ? ` ${agreed} of ${total} members voted like you.` : ''}
      </ThemedText>
      {detail ? <Tally rows={detail.councilVotes} myVote={vote} /> : null}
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
      <ShareButton label="Ask a friend how they’d vote" message={`How would you vote on “${bill.title}”?`} url={billUrl(bill.id)} />
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: Spacing.three },
});
