import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { CouncilVoteRow } from '@/lib/types';

import { SeatArc, type Seat } from './seat-arc';
import { ThemedText } from './themed-text';
import { Avatar, Card } from './ui';

const LABEL: Record<string, string> = {
  yes: 'Yes',
  no: 'No',
  absent: 'Absent',
  excused: 'Excused',
  abstain: 'Abstained',
  other: 'Other',
};

export function agreement(rows: CouncilVoteRow[], myVote: boolean) {
  const counted = rows.filter((r) => r.vote === 'yes' || r.vote === 'no');
  return { agreed: counted.filter((r) => (r.vote === 'yes') === myVote).length, total: counted.length };
}

/** The council's vote as seats around you, with the counts in words. */
export function Tally({ rows, myVote = null }: { rows: CouncilVoteRow[]; myVote?: boolean | null }) {
  const theme = useTheme();
  const yes = rows.filter((r) => r.vote === 'yes').length;
  const no = rows.filter((r) => r.vote === 'no').length;
  const other = rows.length - yes - no;
  if (!rows.length) return null;
  const seats: Seat[] = [...Array<Seat>(yes).fill('yes'), ...Array<Seat>(no).fill('no'), ...Array<Seat>(other).fill('other')];
  const dot = { width: 12, height: 12, borderRadius: 6 };
  return (
    <View style={{ gap: Spacing.three }} accessible accessibilityLabel={`${yes} yes, ${no} no, ${other} not voting`}>
      {rows.length >= 5 ? <SeatArc seats={seats} mine={myVote} /> : null}
      <View style={styles.key}>
        <View style={styles.keyItem}>
          <View style={[dot, { backgroundColor: theme.text }]} />
          <ThemedText type="small">{yes} yes</ThemedText>
        </View>
        <View style={styles.keyItem}>
          <View style={[dot, { borderWidth: 2, borderColor: theme.text }]} />
          <ThemedText type="small">{no} no</ThemedText>
        </View>
        {other ? (
          <View style={styles.keyItem}>
            <View style={[dot, { backgroundColor: theme.border }]} />
            <ThemedText type="small">{other} not voting</ThemedText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function RollCall({ rows, myVote }: { rows: CouncilVoteRow[]; myVote: boolean | null }) {
  const theme = useTheme();
  if (!rows.length) {
    return (
      <Card>
        <ThemedText themeColor="textSecondary">No individual roll call was recorded for this vote.</ThemedText>
      </Card>
    );
  }
  return (
    <Card style={{ gap: Spacing.three }}>
      <Tally rows={rows} myVote={myVote} />
      {rows.map((r) => {
        const counted = r.vote === 'yes' || r.vote === 'no';
        const agrees = myVote !== null && counted ? (r.vote === 'yes') === myVote : null;
        const color = counted ? theme.text : theme.textSecondary;
        return (
          <View key={r.members.id} style={styles.row}>
            <Avatar name={r.members.name} size={34} />
            <View style={{ flex: 1 }}>
              <ThemedText>{r.members.name}</ThemedText>
              {agrees !== null ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {agrees ? 'Voted like you' : 'Voted differently'}
                </ThemedText>
              ) : null}
            </View>
            <ThemedText type="smallBold" style={{ color }}>
              {LABEL[r.vote] ?? r.vote}
            </ThemedText>
          </View>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  key: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: Spacing.three },
  keyItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
});
