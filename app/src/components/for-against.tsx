import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Bill, Position, Stance } from '@/lib/types';

import { ExternalLink } from './external-link';
import { ReportSummaryLink } from './report-summary';
import { ThemedText } from './themed-text';

const STANCE: Record<Stance, string> = {
  support: 'Supported it',
  oppose: 'Opposed it',
  mixed: 'Had mixed views',
  neutral: 'Took no position',
  not_stated: '',
};

/**
 * For and against. When the bill has a hearing record, who supported and opposed it on the record (with the
 * Mayor's position). Otherwise, AI-written tradeoffs from the bill text, the same length on each side.
 */
export function ForAgainst({ bill, defaultOpen = false }: { bill: Bill; defaultOpen?: boolean }) {
  const theme = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  if (bill.ai_hidden) return null;
  // Records saved before counts were added are skipped until the next ingest rewrites them.
  // A record with no witnesses (e.g. the hearing was on last session's version) says less than the tradeoffs do.
  const t = bill.ai_record?.totals;
  const record = t && t.support + t.oppose + t.mixed > 0 ? bill.ai_record : null;
  const tradeoffs = record ? null : bill.ai_tradeoffs;
  if (!record && !tradeoffs) return null;
  const report = [...(bill.documents ?? [])].reverse().find((d) => /committee report/i.test(d.label));

  return (
    <View style={[styles.box, { borderColor: theme.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={styles.header}>
        <ThemedText type="smallBold">For and against</ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1 }}>
          {record ? 'On the record' : 'Tradeoffs, AI from the bill text'}
        </ThemedText>
        <ThemedText type="small" style={{ color: theme.accent }}>
          {open ? 'Hide' : 'Show'}
        </ThemedText>
      </Pressable>

      {open && record ? (
        <View style={styles.body}>
          {record.executive.stance !== 'not_stated' ? (
            <ThemedText type="small">
              <ThemedText type="smallBold">Mayor’s office: </ThemedText>
              {STANCE[record.executive.stance]}
              {record.executive.summary ? `. ${record.executive.summary}` : '.'}
            </ThemedText>
          ) : null}
          <Side label="Supported" color={theme.yes} people={record.support} total={record.totals.support} residents={record.residents.support} empty="No one listed in the report." />
          <Side label="Opposed" color={theme.no} people={record.oppose} total={record.totals.oppose} residents={record.residents.oppose} empty="No one listed in the report." />
          {record.totals.mixed ? <Side label="Mixed views" color={theme.textSecondary} people={record.mixed} total={record.totals.mixed} residents={record.residents.mixed} empty="" /> : null}
          <ThemedText type="small" themeColor="textSecondary">
            From the committee report, which committee staff write after the public hearing. Testimony tends to come from
            organized groups. Pulled out by AI, with each name checked against the report.
          </ThemedText>
          <View style={styles.links}>
            {report ? (
              <ExternalLink href={report.url as `https://${string}`}>
                <ThemedText type="small" style={{ color: theme.accent }}>
                  Read the committee report ↗
                </ThemedText>
              </ExternalLink>
            ) : null}
            <ReportSummaryLink billId={bill.id} />
          </View>
        </View>
      ) : null}

      {open && tradeoffs ? (
        <View style={styles.body}>
          <List label="What it would do" items={tradeoffs.does} />
          <List label="What it would cost or limit" items={tradeoffs.costs} />
          <ThemedText type="small" themeColor="textSecondary">
            Written by AI from the bill text, with the same number of points on each side. We don’t have public
            testimony for this bill. It can contain mistakes.
          </ThemedText>
          <ReportSummaryLink billId={bill.id} />
        </View>
      ) : null}
    </View>
  );
}

function Side({ label, color, people, total, residents, empty }: { label: string; color: string; people: Position[]; total: number; residents: number; empty: string }) {
  const others = Math.max(0, total - residents - people.length);
  const rest = [
    residents ? `${residents} ${residents === 1 ? 'resident' : 'residents'}` : '',
    others ? `${others} more from organizations` : '',
  ].filter(Boolean);
  return (
    <View style={{ gap: Spacing.one }}>
      <View style={styles.sideLabel}>
        <View style={[styles.dot, { backgroundColor: color }]} />
        <ThemedText type="smallBold">
          {label}
          {total ? ` (${total})` : ''}
        </ThemedText>
      </View>
      {people.map((p) => (
        <ThemedText key={p.who} type="small" style={styles.item}>
          <ThemedText type="smallBold">{p.who}: </ThemedText>
          {p.reason}
        </ThemedText>
      ))}
      {rest.length || !total ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.item}>
          {total ? `${people.length ? 'Plus ' : ''}${rest.join(' and ')}` : empty}
        </ThemedText>
      ) : null}
    </View>
  );
}

function List({ label, items }: { label: string; items: string[] }) {
  return (
    <View style={{ gap: Spacing.one }}>
      <ThemedText type="smallBold">{label}</ThemedText>
      {items.map((t) => (
        <View key={t} style={styles.bulletRow}>
          <ThemedText type="small">•</ThemedText>
          <ThemedText type="small" style={{ flex: 1 }}>
            {t}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, padding: Spacing.three },
  body: { gap: Spacing.three, paddingHorizontal: Spacing.three, paddingBottom: Spacing.three },
  sideLabel: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  dot: { width: 8, height: 8, borderRadius: 4 },
  item: { paddingLeft: Spacing.three },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, alignItems: 'center' },
  bulletRow: { flexDirection: 'row', gap: Spacing.two },
});
