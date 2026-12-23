import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fetchImpacts, fetchSubjects, fetchSubtopics } from '@/lib/data';
import type { Bill, ImpactArea, Subject, Subtopic } from '@/lib/types';

import { ThemedText } from './themed-text';

function useLookup<T>(load: () => Promise<T[]>): T[] {
  const [rows, setRows] = useState<T[]>([]);
  useEffect(() => {
    let alive = true;
    load()
      .then((r) => alive && setRows(r))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [load]);
  return rows;
}
export const useSubjects = () => useLookup<Subject>(fetchSubjects);
export const useImpacts = () => useLookup<ImpactArea>(fetchImpacts);
export const useSubtopics = () => useLookup<Subtopic>(fetchSubtopics);

type Option = { id: string; label: string };

/** One chip. Shared by the single-select rows below and the multi-select picker in Settings. */
export function Chip({ label, selected, onPress, a11y }: { label: string; selected: boolean; onPress: () => void; a11y?: string }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={a11y ?? label}
      onPress={onPress}
      style={[
        styles.chip,
        { backgroundColor: selected ? theme.accent : theme.backgroundElement, borderColor: selected ? theme.accent : theme.border },
      ]}>
      <ThemedText type="small" style={{ color: selected ? theme.accentText : theme.text }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

/** Horizontal single-select row. `null` means no filter; tapping the selected chip clears it. */
function ChipRow({ value, onChange, allLabel, options }: { value: string | null; onChange: (id: string | null) => void; allLabel: string; options: Option[] }) {
  if (!options.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} style={styles.scroll}>
      <Chip label={allLabel} selected={value === null} onPress={() => onChange(null)} />
      {options.map((o) => (
        <Chip key={o.id} label={o.label} a11y={`Filter by ${o.label}`} selected={value === o.id} onPress={() => onChange(value === o.id ? null : o.id)} />
      ))}
    </ScrollView>
  );
}

/** Subjects, with optional extra chips (e.g. "Split votes") first. */
export function SubjectFilter({ value, onChange, extra = [] }: { value: string | null; onChange: (id: string | null) => void; extra?: Option[] }) {
  const subjects = useSubjects();
  if (!subjects.length) return null;
  return <ChipRow value={value} onChange={onChange} allLabel="All topics" options={[...extra, ...subjects]} />;
}

/** Finer topics under one subject; hidden when that subject has none. */
export function SubtopicFilter({ subject, value, onChange }: { subject: string; value: string | null; onChange: (id: string | null) => void }) {
  const options = useSubtopics().filter((s) => s.subject_id === subject);
  return <ChipRow value={value} onChange={onChange} allLabel="Everything in this topic" options={options} />;
}

/** "Who it affects" groups. */
export function ImpactFilter({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const impacts = useImpacts();
  if (!impacts.length) return null;
  return (
    <View style={{ gap: Spacing.one }}>
      <ThemedText type="small" themeColor="textSecondary">
        Who it affects
      </ThemedText>
      <ChipRow value={value} onChange={onChange} allLabel="Everyone" options={impacts} />
    </View>
  );
}

/** Topic line on a bill: subtopics when the AI found any (more specific), otherwise subjects; then who it affects. */
export function BillTags({ bill }: { bill: Pick<Bill, 'subjects' | 'subtopics' | 'impacts'> }) {
  const theme = useTheme();
  const subjects = useSubjects();
  const subtopics = useSubtopics();
  const impacts = useImpacts();
  const label = (rows: Option[], id: string) => rows.find((r) => r.id === id)?.label;
  const topics = (bill.subtopics?.length ? bill.subtopics.map((id) => label(subtopics, id)) : (bill.subjects ?? []).map((id) => label(subjects, id))).filter(Boolean);
  const groups = (bill.impacts ?? []).map((id) => label(impacts, id)).filter(Boolean);
  if (!topics.length && !groups.length) return null;
  return (
    <View style={{ gap: 2 }}>
      {topics.length ? (
        <ThemedText type="small" style={{ color: theme.accent }}>
          {topics.join(' · ')}
        </ThemedText>
      ) : null}
      {groups.length ? (
        <ThemedText type="small" themeColor="textSecondary">
          Affects: {groups.join(', ')}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** Subject labels only (kept for places that have just subject ids). */
export function SubjectTags({ ids }: { ids: string[] }) {
  return <BillTags bill={{ subjects: ids, subtopics: [], impacts: [] }} />;
}

const styles = StyleSheet.create({
  scroll: { marginHorizontal: -Spacing.three, flexGrow: 0 },
  row: { gap: Spacing.two, paddingHorizontal: Spacing.three },
  chip: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 5 },
});
