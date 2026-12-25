import { View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Community } from '@/lib/types';

import { ThemedText } from './themed-text';

/** The yes/no split appears once this many people have voted. Must match public.vote_tallies. */
export const SPLIT_AT = 10;

const people = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'person has' : 'people have'}`;

/** Before you vote: how many have weighed in, never which way. */
export function VoteCount({ result }: { result: Community | undefined }) {
  if (!result?.total) return null;
  return (
    <ThemedText type="small" themeColor="textSecondary">
      {people(result.total)} voted on this on Open Seat
    </ThemedText>
  );
}

/** After you vote: "Open Seat users: 62% yes · 148 votes", or how many more votes until results show. */
export function CommunityResult({ result, compact = false }: { result: Community | undefined; compact?: boolean }) {
  const theme = useTheme();
  if (!result || result.yes === null || result.no === null) {
    const total = result?.total ?? 0;
    const left = Math.max(1, SPLIT_AT - total);
    const more = `${left} more ${left === 1 ? 'vote' : 'votes'}`;
    return (
      <ThemedText type="small" themeColor="textSecondary">
        {compact
          ? `${total.toLocaleString()} ${total === 1 ? 'vote' : 'votes'} on Open Seat so far · results after ${more}`
          : `${total <= 1 ? "You're one of the first to vote on this." : `${people(total)} voted on this.`} Open Seat results show after ${more}.`}
      </ThemedText>
    );
  }
  const pct = Math.round((result.yes / result.total) * 100);
  return (
    <View style={{ gap: Spacing.one }}>
      <View
        style={{ flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden' }}
        accessible
        accessibilityLabel={`${pct}% of Open Seat users voted yes`}>
        <View style={{ flex: result.yes, backgroundColor: theme.yes, opacity: 0.6 }} />
        <View style={{ flex: result.no, backgroundColor: theme.no, opacity: 0.6 }} />
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        Open Seat users: {pct}% yes · {result.total.toLocaleString()} votes (not a scientific poll)
      </ThemedText>
    </View>
  );
}
