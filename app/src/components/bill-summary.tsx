import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Bill } from '@/lib/types';

import { ExternalLink } from './external-link';
import { ReportSummaryLink } from './report-summary';
import { ThemedText } from './themed-text';

/**
 * Plain-language explainer: AI summary (clearly labeled) and the city's own summary.
 * `brief` is what you need to vote: one sentence, and what happens either way.
 */
export function BillSummary({ bill, brief = false }: { bill: Bill; brief?: boolean }) {
  const theme = useTheme();
  // Hidden after several readers reported it as wrong; the official summary (if any) still shows.
  const ai = bill.ai_hidden ? null : bill.ai_summary;
  const official = bill.official_summary;
  if (!ai && !official) return null;

  return (
    <View style={{ gap: Spacing.three }}>
      {ai ? (
        <View style={[styles.box, { backgroundColor: theme.neutralSoft }]}>
          <ThemedText style={styles.oneLiner}>{ai.one_liner}</ThemedText>
          {!brief ? (
            <View style={{ gap: 4 }}>
              {ai.bullets.map((b, i) => (
                <View key={i} style={styles.bulletRow}>
                  <ThemedText themeColor="textSecondary">•</ThemedText>
                  <ThemedText style={{ flex: 1, fontSize: 15, lineHeight: 21 }}>{b}</ThemedText>
                </View>
              ))}
            </View>
          ) : null}
          <View style={{ gap: Spacing.two }}>
            {!brief ? <Line label="Who it affects" text={ai.who_it_affects} /> : null}
            <Line label="If it passes" text={ai.yes_means} color={theme.yes} />
            <Line label="If it fails" text={ai.no_means} color={theme.no} />
          </View>
          <View style={{ gap: Spacing.one }}>
            <ThemedText type="small" themeColor="textSecondary">
              Written by AI from the official text. It can contain mistakes.
            </ThemedText>
            <View style={styles.footerLinks}>
              <ExternalLink href={bill.source_url as `https://${string}`} style={styles.link}>
                <ThemedText type="small" style={{ color: theme.accent }}>
                  Read the official text ↗
                </ThemedText>
              </ExternalLink>
              <ReportSummaryLink billId={bill.id} />
            </View>
          </View>
        </View>
      ) : null}

      {official && !(brief && ai) ? <OfficialSummary bill={bill} startCollapsed={!!ai} /> : null}
    </View>
  );
}

function Line({ label, text, color }: { label: string; text: string; color?: string }) {
  return (
    <View>
      <ThemedText type="smallBold" style={color ? { color } : undefined}>
        {label}
      </ThemedText>
      <ThemedText style={{ fontSize: 15, lineHeight: 21 }}>{text}</ThemedText>
    </View>
  );
}

function OfficialSummary({ bill, startCollapsed }: { bill: Bill; startCollapsed: boolean }) {
  const [open, setOpen] = useState(!startCollapsed);
  const label = bill.official_summary_label ?? 'Official summary';
  return (
    <View style={{ gap: Spacing.one }}>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ minHeight: 44, justifyContent: 'center' }}>
        <ThemedText type="smallBold">
          {label} {open ? '▾' : '▸'}
        </ThemedText>
      </Pressable>
      {open ? (
        <>
          <ThemedText themeColor="textSecondary" style={{ fontSize: 15, lineHeight: 22 }}>
            {bill.official_summary}
          </ThemedText>
          {bill.official_summary_url && bill.official_summary_url !== bill.source_url ? (
            <ExternalLink href={bill.official_summary_url as `https://${string}`}>
              <ThemedText type="linkPrimary">Open the full {label.toLowerCase()} ↗</ThemedText>
            </ExternalLink>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 12, padding: Spacing.three, gap: Spacing.three },
  oneLiner: { fontSize: 17, lineHeight: 24, fontWeight: 700 },
  bulletRow: { flexDirection: 'row', gap: Spacing.two },
  link: { minHeight: 44, justifyContent: 'center', display: 'flex', alignItems: 'center' },
  footerLinks: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, alignItems: 'center' },
});
