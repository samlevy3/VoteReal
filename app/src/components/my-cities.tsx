import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useSession } from '@/lib/session';
import type { AlertMode } from '@/lib/types';

import { CityList } from './city-picker';
import { ThemedText } from './themed-text';
import { Button, Card, SectionLabel } from './ui';

const ALERT_SUMMARY: Record<AlertMode, string> = { all: 'Alerts for every new bill', follow: 'Alerts for what I follow', none: 'No new-bill alerts' };

/** "ward-1" -> "Ward 1" */
const districtLabel = (id: string) => id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Settings: each city opens its own page. */
export function MyCities() {
  const theme = useTheme();
  const { profile, jurisdictions, myCities, districtIn, updateProfile } = useSession();
  const [adding, setAdding] = useState(false);
  if (!profile || !myCities.length) return null;
  const others = jurisdictions.filter((j) => !myCities.includes(j));
  const openCity = (id: string) => router.push({ pathname: '/city/[id]', params: { id } });
  return (
    <>
      <SectionLabel>My cities</SectionLabel>
      <Card style={{ padding: 0, gap: 0 }}>
        {myCities.map((c, i) => {
          const district = districtIn(c.id);
          const alerts = profile.city_settings[c.id]?.alerts ?? 'none';
          const about = [district ? districtLabel(district) : null, ALERT_SUMMARY[alerts]].filter(Boolean).join(' · ');
          return (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              accessibilityLabel={`${c.name} settings. ${about}`}
              onPress={() => openCity(c.id)}
              style={({ pressed }) => [styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }, pressed && { opacity: 0.6 }]}>
              <View style={{ flex: 1 }}>
                <ThemedText type="smallBold" style={{ fontSize: 17 }}>
                  {c.name}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {about}
                </ThemedText>
              </View>
              <ThemedText themeColor="textSecondary" style={{ fontSize: 22 }}>
                ›
              </ThemedText>
            </Pressable>
          );
        })}
      </Card>
      {others.length && !adding ? <Button label="Add a city" variant="secondary" onPress={() => setAdding(true)} /> : null}
      {others.length && adding ? (
        <CityList
          cities={others}
          action="Add"
          onPick={(id) => {
            setAdding(false);
            updateProfile({ city_settings: { ...profile.city_settings, [id]: {} } }).catch(() => {});
            openCity(id);
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 64, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
});
