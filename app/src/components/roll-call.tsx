import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { CouncilVoteRow } from '@/lib/types';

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

export function TallyBar({ rows }: { rows: CouncilVoteRow[] }) {
  const theme = useTheme();
  const yes = rows.filter((r) => r.vote === 'yes').length;
  const no = rows.filter((r) => r.vote === 'no').length;
  const other = rows.length - yes - no;
  if (!rows.length) return null;
  return (
    <View style={{ gap: Spacing.one }}>
      <View style={styles.bar} accessible accessibilityLabel={`${yes} yes, ${no} no, ${other} not voting`}>
        {yes ? <View style={{ flex: yes, backgroundColor: theme.yes }} /> : null}
        {no ? <View style={{ flex: no, backgroundColor: theme.no }} /> : null}
        {other ? <View style={{ flex: other, backgroundColor: theme.backgroundSelected }} /> : null}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {yes} yes · {no} no{other ? ` · ${other} not voting` : ''}
      </ThemedText>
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
      <TallyBar rows={rows} />
      {rows.map((r) => {
        const counted = r.vote === 'yes' || r.vote === 'no';
        const agrees = myVote !== null && counted ? (r.vote === 'yes') === myVote : null;
        const color = r.vote === 'yes' ? theme.yes : r.vote === 'no' ? theme.no : theme.textSecondary;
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
  bar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
});
