import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useSession } from '@/lib/session';
import type { Bill, Subtopic } from '@/lib/types';

import { useImpacts, useSubjects, useSubtopics } from './subject-filter';
import { ThemedText } from './themed-text';
import { Button } from './ui';

/** Multi-select filters. Topics OR together; groups OR together; topics AND groups. */
export interface Filters {
  subjects: string[];
  /** Narrow a chosen subject to some of its subtopics. */
  subtopics: string[];
  impacts: string[];
  /** Vote screen only. */
  split: boolean;
  routine: boolean;
}

export const NO_FILTERS: Filters = { subjects: [], subtopics: [], impacts: [], split: false, routine: false };

export const filterCount = (f: Filters) => f.subjects.length + f.impacts.length + (f.split ? 1 : 0) + (f.routine ? 1 : 0);

/**
 * What to send to the feed: a subject with some subtopics picked is replaced by those subtopics,
 * so picking "Rent & tenant rights" under Housing narrows Housing instead of adding to it.
 */
export function topicQuery(f: Filters, subtopics: Subtopic[]) {
  const parent = (id: string) => subtopics.find((s) => s.id === id)?.subject_id;
  const narrowed = new Set(f.subtopics.map(parent));
  return { subjects: f.subjects.filter((s) => !narrowed.has(s)), subtopics: f.subtopics };
}

/** Same rules as the database, for lists filtered on the device (My votes). */
export function matchesFilters(b: Pick<Bill, 'subjects' | 'subtopics' | 'impacts'>, f: Filters, subtopics: Subtopic[]) {
  const q = topicQuery(f, subtopics);
  const anyTopic = q.subjects.length + q.subtopics.length > 0;
  const topicOk = !anyTopic || q.subjects.some((s) => b.subjects?.includes(s)) || q.subtopics.some((s) => b.subtopics?.includes(s));
  const groupOk = !f.impacts.length || f.impacts.some((i) => b.impacts?.includes(i));
  return topicOk && groupOk;
}

/** Turn whatever was saved into valid Filters, dropping ids that no longer exist. */
export function cleanFilters(raw: unknown, known?: { subjects: Set<string>; subtopics: Set<string>; impacts: Set<string> }): Filters {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ids = (v: unknown, ok?: Set<string>) =>
    Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && (!ok || ok.has(x))))] : [];
  return {
    subjects: ids(r.subjects, known?.subjects),
    subtopics: ids(r.subtopics, known?.subtopics),
    impacts: ids(r.impacts, known?.impacts),
    split: r.split === true,
    routine: r.routine === true,
  };
}

/**
 * Filters for one screen, saved on the user's profile: they survive reloads, and follow a signed-in user
 * to other devices. Changes apply immediately and are saved shortly after (one write per burst of taps).
 */
export function useSavedFilters(screen: 'vote' | 'history'): [Filters, (f: Filters) => void] {
  const { profile, updateProfile } = useSession();
  const subjects = useSubjects();
  const subtopics = useSubtopics();
  const impacts = useImpacts();
  const [local, setLocal] = useState<Filters | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ profile, updateProfile });
  useEffect(() => {
    latest.current = { profile, updateProfile };
  }, [profile, updateProfile]);

  const known =
    subjects.length && impacts.length
      ? { subjects: new Set(subjects.map((s) => s.id)), subtopics: new Set(subtopics.map((s) => s.id)), impacts: new Set(impacts.map((s) => s.id)) }
      : undefined;
  const saved = cleanFilters(profile?.filters?.[screen], known);
  const value = local ? cleanFilters(local, known) : saved;

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const set = (f: Filters) => {
    setLocal(f);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const { profile: p, updateProfile: save } = latest.current;
      if (!p) return;
      save({ filters: { ...(p.filters ?? {}), [screen]: f } }).catch(() => {}); // best-effort; filters still apply
    }, 600);
  };
  return [value, set];
}

const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** "Filters" button plus the active filters as removable pills. */
export function FilterBar({ value, onChange, voteOptions = false }: { value: Filters; onChange: (f: Filters) => void; voteOptions?: boolean }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const subjects = useSubjects();
  const subtopics = useSubtopics();
  const impacts = useImpacts();
  const label = (rows: { id: string; label: string }[], id: string) => rows.find((r) => r.id === id)?.label ?? id;
  const count = filterCount(value);

  // Pills: a subject that's been narrowed shows its subtopics instead.
  const pills: { key: string; text: string; remove: () => void }[] = [];
  for (const s of value.subjects) {
    const subs = value.subtopics.filter((t) => subtopics.find((x) => x.id === t)?.subject_id === s);
    if (subs.length) {
      for (const t of subs) pills.push({ key: t, text: label(subtopics, t), remove: () => onChange({ ...value, subtopics: toggle(value.subtopics, t) }) });
    } else {
      pills.push({ key: s, text: label(subjects, s), remove: () => onChange({ ...value, subjects: toggle(value.subjects, s) }) });
    }
  }
  for (const i of value.impacts) pills.push({ key: i, text: label(impacts, i), remove: () => onChange({ ...value, impacts: toggle(value.impacts, i) }) });
  if (value.split) pills.push({ key: 'split', text: 'Split votes', remove: () => onChange({ ...value, split: false }) });
  if (value.routine) pills.push({ key: 'routine', text: 'Routine shown', remove: () => onChange({ ...value, routine: false }) });

  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.barScroll} contentContainerStyle={styles.bar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={count ? `Filters, ${count} on` : 'Filters'}
          onPress={() => setOpen(true)}
          style={[styles.filterButton, { borderColor: count ? theme.accent : theme.border, backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="small" style={{ fontWeight: 600, color: count ? theme.accent : theme.text }}>
            Filters{count ? ` · ${count}` : ''}
          </ThemedText>
        </Pressable>
        {pills.map((p) => (
          <Pressable
            key={p.key}
            accessibilityRole="button"
            accessibilityLabel={`Remove filter ${p.text}`}
            onPress={p.remove}
            style={[styles.pill, { backgroundColor: theme.backgroundSelected }]}>
            <ThemedText type="small">{p.text}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={{ fontWeight: 700 }}>
              ×
            </ThemedText>
          </Pressable>
        ))}
        {pills.length > 1 ? (
          <Pressable accessibilityRole="button" onPress={() => onChange(NO_FILTERS)} style={styles.clear}>
            <ThemedText type="small" style={{ color: theme.accent }}>
              Clear all
            </ThemedText>
          </Pressable>
        ) : null}
      </ScrollView>
      <FilterSheet visible={open} value={value} onChange={onChange} onClose={() => setOpen(false)} voteOptions={voteOptions} />
    </>
  );
}

function SelectChip({ label, selected, onPress, small }: { label: string; selected: boolean; onPress: () => void; small?: boolean }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.chip,
        small && styles.chipSmall,
        {
          backgroundColor: selected ? theme.accent : theme.backgroundElement,
          borderColor: selected ? theme.accent : theme.border,
        },
      ]}>
      <ThemedText type="small" style={{ color: selected ? theme.accentText : theme.text, fontWeight: selected ? 600 : 400 }}>
        {selected ? '✓ ' : ''}
        {label}
      </ThemedText>
    </Pressable>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={{ gap: 2 }}>
        <ThemedText type="smallBold">{title}</ThemedText>
        {hint ? (
          <ThemedText type="small" themeColor="textSecondary">
            {hint}
          </ThemedText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function ToggleLine({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  const theme = useTheme();
  return (
    <Pressable onPress={() => onChange(!value)} accessible={false} style={styles.toggle}>
      <View style={{ flex: 1, gap: 2 }}>
        <ThemedText>{label}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {hint}
        </ThemedText>
      </View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: theme.accent, false: theme.border }} />
    </Pressable>
  );
}

/** Full filter picker. Changes apply as you tap; "Show bills" just closes it. */
export function FilterSheet({
  visible,
  value,
  onChange,
  onClose,
  voteOptions,
}: {
  visible: boolean;
  value: Filters;
  onChange: (f: Filters) => void;
  onClose: () => void;
  voteOptions: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const subjects = useSubjects();
  const subtopics = useSubtopics();
  const impacts = useImpacts();

  const toggleSubject = (id: string) => {
    const on = value.subjects.includes(id);
    onChange({
      ...value,
      subjects: toggle(value.subjects, id),
      // Dropping a topic drops its narrowing too.
      subtopics: on ? value.subtopics.filter((t) => subtopics.find((s) => s.id === t)?.subject_id !== id) : value.subtopics,
    });
  };

  const narrowable = value.subjects.filter((s) => subtopics.some((t) => t.subject_id === s));

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : undefined}
      transparent={Platform.OS === 'web'}
      onRequestClose={onClose}>
      <View style={[styles.backdrop, Platform.OS === 'web' && { backgroundColor: 'rgba(0,0,0,0.35)' }]}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.background, paddingTop: Platform.OS === 'ios' ? Spacing.three : insets.top + Spacing.three },
          ]}>
          <View style={styles.header}>
            <ThemedText type="subtitle" style={{ fontSize: 24 }} accessibilityRole="header">
              Filters
            </ThemedText>
            <Pressable accessibilityRole="button" onPress={() => onChange(NO_FILTERS)} style={{ minHeight: 44, justifyContent: 'center' }}>
              <ThemedText style={{ color: theme.accent }}>Reset</ThemedText>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            <Section title="Topics" hint="Show bills on any of these.">
              <View style={styles.wrap}>
                {subjects.map((s) => (
                  <SelectChip key={s.id} label={s.label} selected={value.subjects.includes(s.id)} onPress={() => toggleSubject(s.id)} />
                ))}
              </View>
              {narrowable.map((sid) => (
                <View key={sid} style={[styles.narrow, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
                  <ThemedText type="small" themeColor="textSecondary">
                    Narrow {subjects.find((s) => s.id === sid)?.label ?? sid} to (optional):
                  </ThemedText>
                  <View style={styles.wrap}>
                    {subtopics
                      .filter((t) => t.subject_id === sid)
                      .map((t) => (
                        <SelectChip
                          key={t.id}
                          small
                          label={t.label}
                          selected={value.subtopics.includes(t.id)}
                          onPress={() => onChange({ ...value, subtopics: toggle(value.subtopics, t.id) })}
                        />
                      ))}
                  </View>
                </View>
              ))}
            </Section>

            <Section title="Who it affects" hint="Show bills aimed at any of these groups.">
              <View style={styles.wrap}>
                {impacts.map((i) => (
                  <SelectChip
                    key={i.id}
                    label={i.label}
                    selected={value.impacts.includes(i.id)}
                    onPress={() => onChange({ ...value, impacts: toggle(value.impacts, i.id) })}
                  />
                ))}
              </View>
            </Section>

            {voteOptions ? (
              <Section title="Votes">
                <ToggleLine
                  label="Only split votes"
                  hint="Bills where councilmembers disagreed."
                  value={value.split}
                  onChange={(v) => onChange({ ...value, split: v })}
                />
                <ToggleLine
                  label="Include routine items"
                  hint="Renamings, deadline extensions and other housekeeping."
                  value={value.routine}
                  onChange={(v) => onChange({ ...value, routine: v })}
                />
              </Section>
            ) : null}
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: theme.border, paddingBottom: insets.bottom + Spacing.three }]}>
            <Button label="Show bills" onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  barScroll: { marginHorizontal: -Spacing.three, flexGrow: 0 },
  bar: { gap: Spacing.two, paddingHorizontal: Spacing.three, alignItems: 'center' },
  filterButton: { minHeight: 44, justifyContent: 'center', borderRadius: 999, borderWidth: 1.5, paddingHorizontal: 18 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, borderRadius: 999, paddingLeft: 14, paddingRight: 12 },
  clear: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  sheet: { flex: 1, width: '100%', maxWidth: 640, borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.four, paddingBottom: Spacing.two },
  body: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.four, gap: Spacing.four },
  section: { gap: Spacing.two },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { minHeight: 44, justifyContent: 'center', borderRadius: 999, borderWidth: 1, paddingHorizontal: 16 },
  chipSmall: { paddingHorizontal: 14 },
  narrow: { gap: Spacing.two, borderRadius: 12, borderWidth: 1, padding: Spacing.three },
  toggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.one },
  footer: { paddingHorizontal: Spacing.four, paddingTop: Spacing.three, borderTopWidth: StyleSheet.hairlineWidth },
});
