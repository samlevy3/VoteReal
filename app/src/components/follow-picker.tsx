import { StyleSheet, View } from 'react-native';

import { Chip, useImpacts, useSubjects } from '@/components/subject-filter';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { Bill, Profile } from '@/lib/types';

export type Follows = Pick<Profile, 'notify_subjects' | 'notify_impacts'>;

export const followCount = (f: Follows) => f.notify_subjects.length + f.notify_impacts.length;

export const isFollowed = (b: Pick<Bill, 'subjects' | 'impacts'>, f: Follows) =>
  !!b.subjects?.some((s) => f.notify_subjects.includes(s)) || !!b.impacts?.some((i) => f.notify_impacts.includes(i));

const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** Topics and groups to follow. Used in first-time setup and in Settings. */
export function FollowPicker({ value, onChange }: { value: Follows; onChange: (f: Follows) => void }) {
  const subjects = useSubjects();
  const impacts = useImpacts();
  return (
    <>
      <Group title="Topics" options={subjects} selected={value.notify_subjects} onToggle={(id) => onChange({ ...value, notify_subjects: flip(value.notify_subjects, id) })} />
      <Group title="Bills that affect" options={impacts} selected={value.notify_impacts} onToggle={(id) => onChange({ ...value, notify_impacts: flip(value.notify_impacts, id) })} />
    </>
  );
}

function Group({ title, options, selected, onToggle }: { title: string; options: { id: string; label: string }[]; selected: string[]; onToggle: (id: string) => void }) {
  if (!options.length) return null;
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="smallBold">{title}</ThemedText>
      <View style={styles.wrap}>
        {options.map((o) => {
          const on = selected.includes(o.id);
          return <Chip key={o.id} label={o.label} selected={on} a11y={`${on ? 'Stop following' : 'Follow'} ${o.label}`} onPress={() => onToggle(o.id)} />;
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two } });
