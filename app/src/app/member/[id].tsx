import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { useSubjects } from '@/components/subject-filter';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Card, Empty, ErrorNote, formatDate, Loading, Meter, Pill, Screen, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { fetchDistricts, fetchMemberDetail, useLoad } from '@/lib/data';
import { useSession } from '@/lib/session';

const LABEL: Record<string, string> = { yes: 'Yes', no: 'No', absent: 'Absent', excused: 'Excused', abstain: 'Abstained', other: 'Other' };

export default function MemberScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { city } = useSession();
  const subjects = useSubjects();
  const detail = useLoad(async () => {
    const d = await fetchMemberDetail(id);
    const districts = city ? await fetchDistricts(city.id).catch(() => []) : [];
    return { ...d, districtName: districts.find((x) => x.id === d.member.district_id)?.name ?? null };
  }, id);

  if (detail.error && !detail.data) return <ErrorNote message={detail.error} onRetry={detail.reload} />;
  if (!detail.data) return <Loading />;
  const { member: m, bySubject, shared, districtName } = detail.data;

  const counted = shared.filter((s) => s.memberVote === 'yes' || s.memberVote === 'no');
  const agreed = counted.filter((s) => (s.memberVote === 'yes') === s.myVote).length;
  const contested = counted.filter((s) => s.bill.contested);
  const cAgreed = contested.filter((s) => (s.memberVote === 'yes') === s.myVote).length;
  const label = (sid: string) => subjects.find((s) => s.id === sid)?.label ?? sid;
  const open = (u: string) => Linking.openURL(u).catch(() => {});

  return (
    <Screen edges={['left', 'right']}>
      <Stack.Screen options={{ title: '' }} />
      <View style={styles.header}>
        <Avatar name={m.name} size={56} />
        <View style={{ flex: 1 }}>
          <ThemedText type="subtitle" style={{ fontSize: 26, lineHeight: 32 }}>
            {m.name}
          </ThemedText>
          <ThemedText themeColor="textSecondary">
            {[m.title, m.seat === 'district' ? districtName : m.seat === 'at_large' ? 'Citywide seat' : null].filter(Boolean).join(' · ')}
          </ThemedText>
        </View>
      </View>
      <View style={styles.actions}>
        {m.email ? <Button label="Email" variant="secondary" style={{ flex: 1 }} onPress={() => open(`mailto:${m.email}`)} /> : null}
        {m.phone ? <Button label="Call" variant="secondary" style={{ flex: 1 }} onPress={() => open(`tel:${m.phone!.replace(/[^\d+]/g, '')}`)} /> : null}
        {m.website ? <Button label="Website" variant="secondary" style={{ flex: 1 }} onPress={() => open(m.website!)} /> : null}
      </View>

      {counted.length === 0 ? (
        <Empty title="No shared votes yet" body={`Vote on decided ${city?.name ?? ''} bills to see how often you agree.`}>
          <Button label="Start voting" onPress={() => router.navigate('/')} />
        </Empty>
      ) : (
        <>
          <Card>
            <ThemedText style={{ fontSize: 28, fontWeight: 700 }}>
              {contested.length >= 3 ? Math.round((cAgreed / contested.length) * 100) : Math.round((agreed / counted.length) * 100)}%
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              {contested.length >= 3
                ? `agreement on split votes (${cAgreed} of ${contested.length}). On all votes: ${agreed} of ${counted.length}.`
                : `agreement on ${counted.length} ${counted.length === 1 ? 'vote' : 'votes'}. Vote on a few split votes for a sharper picture.`}
            </ThemedText>
          </Card>

          {bySubject.length ? <SectionLabel>By topic</SectionLabel> : null}
          {bySubject.map((t) => {
            const useC = t.contested_compared >= 2;
            const a = useC ? t.contested_agreed : t.agreed;
            const c = useC ? t.contested_compared : t.compared;
            return (
              <View key={t.subject} style={{ gap: 4 }}>
                <View style={styles.topicRow}>
                  <ThemedText type="smallBold" style={{ flex: 1 }}>
                    {label(t.subject)}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {a} of {c}
                    {useC ? ' split votes' : ''}
                  </ThemedText>
                </View>
                <Meter value={c ? a / c : 0} tone={c && a / c >= 0.5 ? 'yes' : 'no'} />
              </View>
            );
          })}

          <SectionLabel>Votes you share</SectionLabel>
          {shared.slice(0, 40).map((s) => {
            const same = (s.memberVote === 'yes' || s.memberVote === 'no') && (s.memberVote === 'yes') === s.myVote;
            return (
              <Pressable key={s.bill.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/bill/[id]', params: { id: s.bill.id } })}>
                <Card>
                  <ThemedText type="smallBold" numberOfLines={2}>
                    {s.bill.title}
                  </ThemedText>
                  <View style={styles.meta}>
                    <Pill label={`You: ${s.myVote ? 'Yes' : 'No'}`} tone={s.myVote ? 'yes' : 'no'} />
                    <Pill label={`${m.name.split(' ')[0]}: ${LABEL[s.memberVote] ?? s.memberVote}`} tone={s.memberVote === 'yes' ? 'yes' : s.memberVote === 'no' ? 'no' : 'neutral'} />
                    {s.bill.contested ? <Pill label="Split vote" tone="accent" /> : null}
                    <ThemedText type="small" themeColor="textSecondary" style={{ marginLeft: 'auto' }}>
                      {same ? 'Agreed' : 'Differed'} · {formatDate(s.bill.decided_on)}
                    </ThemedText>
                  </View>
                </Card>
              </Pressable>
            );
          })}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  actions: { flexDirection: 'row', gap: Spacing.two },
  topicRow: { flexDirection: 'row', alignItems: 'center' },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.two },
});
