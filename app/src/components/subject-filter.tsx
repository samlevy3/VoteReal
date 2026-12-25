import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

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
        { backgroundColor: selected ? theme.text : theme.backgroundElement, borderColor: selected ? theme.text : theme.border },
      ]}>
      <ThemedText type="small" style={{ color: selected ? theme.background : theme.text }}>
        {label}
      </ThemedText>
    </Pressable>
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

const styles = StyleSheet.create({
  chip: { minHeight: 40, justifyContent: 'center', borderRadius: 999, borderWidth: 1, paddingHorizontal: 14 },
});
