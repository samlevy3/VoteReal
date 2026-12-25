import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BillCard } from '@/components/bill-card';
import { CommunityResult, VoteCount } from '@/components/community';
import { ShareButton } from '@/components/share-button';
import { billUrl } from '@/lib/share';
import { ContactReps } from '@/components/contact-reps';
import { ExternalLink } from '@/components/external-link';
import { agreement, RollCall, TallyBar } from '@/components/roll-call';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Empty, formatDate, Loading, Screen, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { castVote, fetchBill, fetchCommunity, fetchVersions, useLoad, withdrawVote } from '@/lib/data';
import { continueWithGoogle, googleAuthEnabled } from '@/lib/google';
import { useSession } from '@/lib/session';

export default function BillScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { jurisdictions, profile, isAnonymous, updateProfile } = useSession();
  const detail = useLoad(async () => {
    const [d, community] = await Promise.all([fetchBill(id), fetchCommunity([id]).catch(() => new Map())]);
    const versions = await fetchVersions(d.bill).catch(() => []);
    return { ...d, community: community.get(id), versions };
  }, id);
  const [busy, setBusy] = useState(false);

  if (detail.error && !detail.data) {
    return (
      <SafeAreaView style={{ flex: 1, padding: Spacing.three }}>
        <Empty title="We couldn't open this bill" body="The link may be incomplete, the bill may have been withdrawn, or your connection dropped.">
          <Button label="Try again" onPress={detail.reload} />
          <Button label="Vote on other bills" variant="secondary" onPress={() => router.replace('/')} />
        </Empty>
      </SafeAreaView>
    );
  }
  if (!detail.data) return <Loading />;

  const { bill, councilVotes, myVote, community, versions } = detail.data;
  const city = jurisdictions.find((j) => j.id === bill.jurisdiction_id);
  const body = city?.body_name ?? 'council';
  const decided = bill.outcome !== null;
  const canSeeResult = decided && myVote !== null;
  // Labels like "Enacted" or "Final Reading" give the result away, so before you vote only list the early ones.
  const EARLY = /introduc|committee|hearing|notice|summary|fiscal/i;
  const docs = decided && !canSeeResult ? bill.documents.filter((d) => EARLY.test(d.label)) : bill.documents;

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
      await detail.reload();
    } catch (e) {
      if (Platform.OS === 'web') window.alert(`That didn't save. ${(e as Error).message}`);
      else Alert.alert('Not saved', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const voteButtons = (
    <View style={styles.actions}>
      <Button label="No" variant={myVote?.vote === false ? 'no' : 'secondary'} style={{ flex: 1 }} disabled={busy} onPress={() => act(() => castVote(bill.id, false))} accessibilityLabel="Vote no" />
      <Button label="Yes" variant={myVote?.vote === true ? 'yes' : 'secondary'} style={{ flex: 1 }} disabled={busy} onPress={() => act(() => castVote(bill.id, true))} accessibilityLabel="Vote yes" />
    </View>
  );

  // Someone new, usually from a shared link: say what this is, keep the vote in reach, then lead into setup.
  const isNew = !!profile && !profile.onboarded_at;
  const goOn = () => {
    if (profile?.jurisdiction_id !== bill.jurisdiction_id) updateProfile({ jurisdiction_id: bill.jurisdiction_id, district_id: null }).catch(() => {});
    router.push('/setup');
  };
  const newVoteButtons = (
    <View style={styles.actions}>
      <Button label="No" variant="no" style={{ flex: 1 }} disabled={busy} onPress={() => act(() => castVote(bill.id, false))} accessibilityLabel="Vote no" />
      <Button label="Yes" variant="yes" style={{ flex: 1 }} disabled={busy} onPress={() => act(() => castVote(bill.id, true))} accessibilityLabel="Vote yes" />
    </View>
  );
  const alike = myVote && councilVotes.length ? agreement(councilVotes, myVote.vote) : null;
  const footer = !isNew ? undefined : myVote === null ? newVoteButtons : <Button label="See who votes like you" onPress={goOn} />;

  return (
    <Screen edges={['left', 'right']} footer={footer} footerAboveTabs={false} topKey={isNew && myVote ? 'voted' : 'reading'} refreshControl={<RefreshControl refreshing={detail.refreshing} onRefresh={detail.reload} />}>
      {isNew && myVote === null ? (
        <View style={{ gap: Spacing.one }}>
          <ThemedText type="smallBold" style={{ fontSize: 18 }}>
            How would you vote?
          </ThemedText>
          <ThemedText themeColor="textSecondary">
            This is a real {body} bill. Vote on it, then see which {city?.member_noun.toLowerCase() ?? 'member'}s vote like you. No sign-up needed.
          </ThemedText>
          {isAnonymous && googleAuthEnabled ? (
            <Pressable accessibilityRole="button" onPress={() => continueWithGoogle('signIn', `/bill/${bill.id}`).catch(() => {})} style={{ minHeight: 44, justifyContent: 'center' }}>
              <ThemedText type="linkPrimary">Already use VoteReal? Sign in</ThemedText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {isNew && myVote ? (
        <Card style={{ gap: Spacing.three }}>
          <ThemedText type="smallBold" style={{ fontSize: 20, lineHeight: 27 }}>
            You voted {myVote.vote ? 'Yes' : 'No'}.{' '}
            {canSeeResult ? `The ${body} ${bill.outcome === 'passed' ? 'passed' : 'rejected'} it ${bill.yes_count}–${bill.no_count}.` : `The ${body} hasn't decided yet.`}
          </ThemedText>
          <ThemedText themeColor="textSecondary">
            {canSeeResult && alike ? `${alike.agreed} of ${alike.total} members voted like you. ` : ''}
            Vote on a few more and you&apos;ll see who votes like you most often.
          </ThemedText>
          {canSeeResult && councilVotes.length ? <TallyBar rows={councilVotes} /> : null}
        </Card>
      ) : null}
      <BillCard bill={bill} revealOutcome={canSeeResult} detailed />

      {isNew ? null : <SectionLabel>Your vote</SectionLabel>}
      {isNew ? null : myVote === null ? (
        <Card style={{ gap: Spacing.three }}>
          <ThemedText themeColor="textSecondary">
            {decided ? `Vote to see how the ${body} voted.` : `How would you vote? The ${body} hasn't decided yet.`}
          </ThemedText>
          {voteButtons}
        </Card>
      ) : !decided ? (
        <Card style={{ gap: Spacing.three }}>
          <ThemedText themeColor="textSecondary">You can change your vote until the {body} decides.</ThemedText>
          {voteButtons}
          <Button label="Withdraw my vote" variant="ghost" disabled={busy} onPress={() => act(() => withdrawVote(bill.id))} />
        </Card>
      ) : (
        <Card>
          <ThemedText type="smallBold" style={{ fontSize: 18 }}>
            You voted {myVote.vote ? 'Yes' : 'No'}
            {myVote.before_decision ? ' before the council did' : ''}.
          </ThemedText>
          {councilVotes.length ? (
            <ThemedText themeColor="textSecondary">
              {(() => {
                const a = agreement(councilVotes, myVote.vote);
                return `${a.agreed} of ${a.total} members voted like you.`;
              })()}
            </ThemedText>
          ) : null}
        </Card>
      )}

      {myVote !== null ? <CommunityResult result={community} /> : <VoteCount result={community} />}
      <ShareButton label="Share this bill" message={`How would you vote on “${bill.title}”?`} url={billUrl(bill.id)} />
      {myVote !== null && !decided ? <ContactReps bill={bill} vote={myVote.vote} /> : null}

      {canSeeResult ? (
        <>
          <SectionLabel>
            {body} vote · {bill.outcome === 'passed' ? 'Passed' : 'Failed'} {bill.yes_count}–{bill.no_count}
            {bill.contested ? ' · split vote' : ''} · {formatDate(bill.decided_on)}
          </SectionLabel>
          <RollCall rows={councilVotes} myVote={myVote.vote} />
        </>
      ) : null}

      {versions.length ? (
        <>
          <SectionLabel>Other versions of this bill</SectionLabel>
          <Card>
            <ThemedText type="small" themeColor="textSecondary">
              The {body} filed this policy as more than one bill (for example an emergency version that takes effect right
              away and a permanent one). Your vote here counts for this version.
            </ThemedText>
            {versions.map((v) => (
              <Pressable
                key={v.id}
                accessibilityRole="link"
                style={{ minHeight: 44, justifyContent: 'center' }}
                onPress={() => router.push({ pathname: '/bill/[id]', params: { id: v.id } })}>
                <ThemedText type="linkPrimary">
                  {v.file_number} · {v.title}
                  {/* Results stay hidden until you've voted, so a sibling's outcome isn't a spoiler. */}
                  {canSeeResult && v.outcome ? ` · ${v.outcome === 'passed' ? 'passed' : 'failed'}` : ''}
                </ThemedText>
              </Pressable>
            ))}
          </Card>
        </>
      ) : null}

      {/* A decided bill's status ("Passed", "Enacted"…) gives away the result, so it waits for your vote too. */}
      {bill.status && (!decided || canSeeResult) ? (
        <ThemedText type="small" themeColor="textSecondary">
          Latest status: {bill.status}
        </ThemedText>
      ) : null}

      {docs.length ? (
        <>
          <SectionLabel>Official documents</SectionLabel>
          <Card>
            {docs.slice(0, 12).map((d) => (
              <ExternalLink key={d.url} href={d.url as `https://${string}`}>
                <ThemedText type="linkPrimary">{d.label.trim()} ↗</ThemedText>
              </ExternalLink>
            ))}
            {docs.length < bill.documents.length ? (
              <ThemedText type="small" themeColor="textSecondary">
                Documents that give away the result appear after you vote.
              </ThemedText>
            ) : null}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: Spacing.three },
});
