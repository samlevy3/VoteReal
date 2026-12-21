import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fetchSubjects } from '@/lib/data';
import type { Subject } from '@/lib/types';

import { ThemedText } from './themed-text';

export function useSubjects() {
  const [subjects, setSubjects] = useState<Subject[]>([]);
  useEffect(() => {
    let alive = true;
    fetchSubjects()
      .then((s) => alive && setSubjects(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return subjects;
}

/**
 * Horizontal, single-select chips: "All topics", optional extra chips (e.g. "Split votes"),
 * then every subject. `null` means no filter.
 */
export function SubjectFilter({
  value,
  onChange,
  extra = [],
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  extra?: { id: string; label: string }[];
}) {
  const theme = useTheme();
  const subjects = useSubjects();
  if (!subjects.length) return null;

  const chip = (id: string | null, label: string) => {
    const selected = value === id;
    return (
      <Pressable
        key={id ?? 'all'}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={id ? `Filter by ${label}` : 'Show all subjects'}
        onPress={() => onChange(selected && id ? null : id)}
        style={[
          styles.chip,
          { backgroundColor: selected ? theme.accent : theme.backgroundElement, borderColor: selected ? theme.accent : theme.border },
        ]}>
        <ThemedText type="small" style={{ color: selected ? theme.accentText : theme.text }}>
          {label}
        </ThemedText>
      </Pressable>
    );
  };

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} style={styles.scroll}>
      {chip(null, 'All topics')}
      {extra.map((e) => chip(e.id, e.label))}
      {subjects.map((s) => chip(s.id, s.label))}
    </ScrollView>
  );
}

export function SubjectTags({ ids }: { ids: string[] }) {
  const theme = useTheme();
  const subjects = useSubjects();
  const labels = ids.map((id) => subjects.find((s) => s.id === id)?.label).filter(Boolean);
  if (!labels.length) return null;
  return (
    <ThemedText type="small" style={{ color: theme.accent }}>
      {labels.join(' · ')}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  scroll: { marginHorizontal: -Spacing.three, flexGrow: 0 },
  row: { gap: Spacing.two, paddingHorizontal: Spacing.three },
  chip: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 5 },
});
