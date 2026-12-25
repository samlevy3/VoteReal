import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import type { Bill } from '@/lib/types';

import { BillSummary } from './bill-summary';
import { ForAgainst } from './for-against';
import { ExternalLink } from './external-link';
import { BillTags } from './subject-filter';
import { ThemedText } from './themed-text';
import { Card, formatDate, Pill } from './ui';

export function StatusPill({ bill }: { bill: Bill }) {
  if (!bill.outcome) return <Pill label="Upcoming" tone="accent" />;
  return <Pill label="Decided" />;
}

export function NextVote({ bill }: { bill: Bill }) {
  if (bill.outcome || !bill.next_vote_label) return null;
  return <Pill label={bill.next_vote_on ? 'Vote coming up' : 'Final vote next'} tone="accent" />;
}

export function OutcomePill({ bill }: { bill: Bill }) {
  if (!bill.outcome) return null;
  return <Pill label={bill.outcome === 'passed' ? 'Passed' : 'Failed'} tone={bill.outcome === 'passed' ? 'yes' : 'no'} />;
}

/**
 * The official record of a bill. We show the source's own words (no AI summary)
 * and always link to the official page.
 */
export function BillCard({ bill, revealOutcome = false, detailed = false }: { bill: Bill; revealOutcome?: boolean; detailed?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const showToggle = bill.official_title.trim() !== bill.title.trim();
  const dateLine = bill.introduced_on ? `Introduced ${formatDate(bill.introduced_on)}` : null;

  return (
    <Card style={{ gap: Spacing.three }}>
      <View style={styles.row}>
        <StatusPill bill={bill} />
        <NextVote bill={bill} />
        {revealOutcome ? <OutcomePill bill={bill} /> : null}
        {revealOutcome && bill.contested ? <Pill label={`Split ${bill.yes_count}–${bill.no_count}`} /> : null}
        <ThemedText type="small" themeColor="textSecondary" style={{ marginLeft: 'auto' }}>
          {bill.bill_type} · {bill.file_number}
        </ThemedText>
      </View>

      <View style={{ gap: Spacing.one }}>
        <BillTags bill={bill} />
        <ThemedText style={styles.title} accessibilityRole="header">
          {bill.title}
        </ThemedText>
      </View>

      <BillSummary bill={bill} />
      <ForAgainst bill={bill} defaultOpen={detailed} />

      {showToggle ? (
        <View style={{ gap: Spacing.one }}>
          <ThemedText themeColor="textSecondary" numberOfLines={expanded ? undefined : bill.ai_summary || bill.official_summary ? 2 : 5} style={styles.official}>
            {bill.official_title}
          </ThemedText>
          <Pressable onPress={() => setExpanded((e) => !e)} accessibilityRole="button" hitSlop={8}>
            <ThemedText type="linkPrimary">{expanded ? 'Show less' : 'Show the full official title'}</ThemedText>
          </Pressable>
        </View>
      ) : null}

      <View style={{ gap: 2 }}>
        {bill.sponsors.length ? (
          <ThemedText type="small" themeColor="textSecondary">
            Sponsored by {bill.sponsors.slice(0, 4).join(', ')}
            {bill.sponsors.length > 4 ? ` +${bill.sponsors.length - 4}` : ''}
          </ThemedText>
        ) : null}
        {!bill.outcome && bill.next_vote_label ? (
          <ThemedText type="small" style={{ fontWeight: 700 }} themeColor="text">
            {bill.next_vote_label}
          </ThemedText>
        ) : null}
        {dateLine ? (
          <ThemedText type="small" themeColor="textSecondary">
            {dateLine}
            {revealOutcome && bill.decided_on ? ` · Decided ${formatDate(bill.decided_on)}` : ''}
          </ThemedText>
        ) : null}
      </View>

      <ExternalLink href={bill.source_url as `https://${string}`}>
        <ThemedText type="linkPrimary">Read the full bill on the official site ↗</ThemedText>
      </ExternalLink>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexWrap: 'wrap' },
  title: { fontSize: 22, lineHeight: 29, fontWeight: 700 },
  official: { fontSize: 15, lineHeight: 22 },
});
