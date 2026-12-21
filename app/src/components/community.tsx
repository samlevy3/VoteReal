import { View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Community } from '@/lib/types';

import { ThemedText } from './themed-text';

/** "VoteReal users: 62% yes · 148 votes". Results only exist once 25+ people have voted. */
export function CommunityResult({ result, compact = false }: { result: Community | undefined; compact?: boolean }) {
  const theme = useTheme();
  if (!result) {
    return compact ? null : (
      <ThemedText type="small" themeColor="textSecondary">
        VoteReal results appear once 25 people have voted on this bill.
      </ThemedText>
    );
  }
  const pct = Math.round((result.yes / result.total) * 100);
  return (
    <View style={{ gap: Spacing.one }}>
      <View style={{ flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden' }} accessible accessibilityLabel={`${pct}% of VoteReal users voted yes`}>
        <View style={{ flex: result.yes, backgroundColor: theme.yes, opacity: 0.6 }} />
        <View style={{ flex: result.no, backgroundColor: theme.no, opacity: 0.6 }} />
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        VoteReal users: {pct}% yes · {result.total.toLocaleString()} votes (not a scientific poll)
      </ThemedText>
    </View>
  );
}
