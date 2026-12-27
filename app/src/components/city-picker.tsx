import { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP_FONT } from '@/constants/fonts';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useSession } from '@/lib/session';
import type { Jurisdiction } from '@/lib/types';

import { ThemedText } from './themed-text';
import { Button, SectionLabel } from './ui';

/** Below this many, a list is quicker to read than a search box. */
const SEARCH_FROM = 8;

/** Cities to choose from, with a search box once there are enough to need one. */
export function CityList({ cities, selected, onPick, action }: { cities: Jurisdiction[]; selected?: string; onPick: (id: string) => void; /** Shown on the right, e.g. "Add". */ action?: string }) {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q ? cities.filter((c) => c.name.toLowerCase().includes(q)) : cities;
  return (
    <View style={{ gap: Spacing.two }}>
      {cities.length >= SEARCH_FROM ? (
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search cities"
          placeholderTextColor={theme.textSecondary}
          accessibilityLabel="Search cities"
          autoCorrect={false}
          style={[styles.search, { color: theme.text, borderColor: theme.border, backgroundColor: theme.backgroundElement }]}
        />
      ) : null}
      {shown.length ? (
        <View style={[styles.list, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
          {shown.map((c, i) => (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              accessibilityState={{ selected: c.id === selected }}
              accessibilityLabel={action ? `${action} ${c.name}` : c.name}
              onPress={() => onPick(c.id)}
              style={({ pressed }) => [styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }, pressed && { opacity: 0.6 }]}>
              <ThemedText style={{ flex: 1, fontWeight: c.id === selected ? 700 : 400 }}>{c.name}</ThemedText>
              {c.id === selected || action ? <ThemedText style={{ color: theme.accent, fontWeight: 700 }}>{c.id === selected ? '✓' : action}</ThemedText> : null}
            </Pressable>
          ))}
        </View>
      ) : (
        <ThemedText themeColor="textSecondary">We don&apos;t cover a city by that name yet.</ThemedText>
      )}
    </View>
  );
}

/** The city on screen, as a control: tap it to change city or add one. */
export function CitySwitcher({ title = false }: { /** Show it as the page's title. */ title?: boolean }) {
  const theme = useTheme();
  const { city, jurisdictions } = useSession();
  const [open, setOpen] = useState(false);
  if (!city) return title ? <ThemedText type="subtitle">Open Seat</ThemedText> : null;
  const name = title ? (
    <ThemedText type="subtitle" accessibilityRole="header" style={{ flexShrink: 1 }}>
      {city.name}
    </ThemedText>
  ) : (
    <ThemedText style={{ color: theme.accent, fontWeight: 600 }}>{city.name}</ThemedText>
  );
  if (jurisdictions.length < 2) return name;
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${city.name}. Change city`} onPress={() => setOpen(true)} style={({ pressed }) => [styles.switcher, pressed && { opacity: 0.6 }]}>
        {name}
        <View style={[styles.chevron, title && styles.chevronLarge, { borderColor: theme.accent }]} />
      </Pressable>
      {open ? <CitySheet onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CitySheet({ onClose }: { onClose: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { city, jurisdictions, myCities, switchCity } = useSession();
  const [problem, setProblem] = useState<string | null>(null);
  const others = jurisdictions.filter((j) => !myCities.includes(j));
  const pick = (id: string) =>
    switchCity(id)
      .then(onClose)
      .catch((e) => setProblem(`That didn't save. ${(e as Error).message}`));
  return (
    <Modal visible animationType="slide" presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : undefined} transparent={Platform.OS === 'web'} onRequestClose={onClose}>
      <View style={[styles.backdrop, Platform.OS === 'web' && { backgroundColor: 'rgba(0,0,0,0.35)' }]}>
        <View style={[styles.sheet, { backgroundColor: theme.background, paddingTop: Platform.OS === 'ios' ? Spacing.three : insets.top + Spacing.three }]}>
          <View style={styles.header}>
            <ThemedText type="subtitle" accessibilityRole="header">
              Cities
            </ThemedText>
            <Button label="Close" variant="ghost" onPress={onClose} style={{ minHeight: 44, paddingHorizontal: 0 }} />
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {problem ? <ThemedText style={{ color: theme.no }}>{problem}</ThemedText> : null}
            <SectionLabel>My cities</SectionLabel>
            <CityList cities={myCities} selected={city?.id} onPick={pick} />
            {others.length ? (
              <>
                <SectionLabel>Add a city</SectionLabel>
                <CityList cities={others} onPick={pick} action="Add" />
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  search: { fontFamily: APP_FONT, fontSize: 17, minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.three },
  list: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  switcher: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 10, maxWidth: '100%' },
  // A small downward chevron drawn from two borders, so it looks the same on every device.
  chevron: { width: 8, height: 8, borderRightWidth: 2, borderBottomWidth: 2, transform: [{ rotate: '45deg' }], marginTop: -4, marginRight: 4 },
  chevronLarge: { width: 11, height: 11, borderRightWidth: 3, borderBottomWidth: 3 },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  sheet: { flex: 1, width: '100%', maxWidth: 640, borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.four },
  body: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.five, gap: Spacing.two },
});
