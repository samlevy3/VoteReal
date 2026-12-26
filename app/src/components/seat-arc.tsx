import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

import { ThemedText } from './themed-text';

export type Seat = 'yes' | 'no' | 'other';

/** The brand mark: an arc of council seats, the last one yours. */
export function SeatMark({ width, color, yours }: { width: number; color: string; yours: string }) {
  const seat = width * 0.155;
  const radius = (width - seat) / 2;
  return (
    <View style={{ width, height: radius + seat }} aria-hidden>
      {arc(7, radius).map((p, i) => (
        <View key={i} style={[styles.dot, { left: p.x, top: p.y, width: seat, height: seat, borderRadius: seat / 2, backgroundColor: i === 6 ? yours : color }]} />
      ))}
    </View>
  );
}

/**
 * How the council voted, one seat per member: filled for yes, open for no, faint for not voting.
 * You're in the middle, drawn the same way.
 */
export function SeatArc({ seats, mine }: { seats: Seat[]; mine: boolean | null }) {
  const theme = useTheme();
  const n = seats.length;
  const width = 252;
  const { size, seats: spots } = layout(n, width);
  const radius = (width - size) / 2;
  const you = 36;
  return (
    <View style={{ width, height: radius + size + 6, alignSelf: 'center' }} aria-hidden>
      {spots.map((p, i) => {
        const s = seats[i]!;
        return (
          <View
            key={i}
            style={[
              styles.dot,
              { left: p.x, top: p.y, width: size, height: size, borderRadius: size / 2, borderWidth: s === 'other' ? 0 : size < 16 ? 2.5 : 3, borderColor: theme.text },
              { backgroundColor: s === 'yes' ? theme.text : s === 'other' ? theme.border : 'transparent' },
            ]}
          />
        );
      })}
      {mine !== null ? (
        <View style={[styles.you, { bottom: 0 }]}>
          <View style={{ width: you, height: you, borderRadius: you / 2, borderWidth: 6, borderColor: theme.brand, backgroundColor: mine ? theme.brand : 'transparent' }} />
          <ThemedText type="smallBold">You</ThemedText>
        </View>
      ) : null}
    </View>
  );
}

/** One row for small councils; big ones (New York has 51) get up to three, like seats in a chamber. */
function layout(n: number, width: number) {
  const gap = 4;
  const fit = (size: number, rows: number) =>
    Array.from({ length: rows }, (_, k) => (width - size) / 2 - k * (size + gap));
  const capacity = (size: number, rows: number) =>
    fit(size, rows).reduce((sum, r) => sum + Math.floor((Math.PI * r) / (size + gap)) + 1, 0);
  let rows = 1;
  let size = 24;
  while (capacity(size, rows) < n) {
    if (size > (rows < 3 ? 14 : 6)) size -= 1;
    else if (rows < 3) {
      rows += 1;
      size = 24;
    } else break;
  }
  const radii = fit(size, rows);
  const total = radii.reduce((a, r) => a + r, 0);
  const counts = radii.map((r) => Math.floor((n * r) / total));
  for (let i = 0; counts.reduce((a, c) => a + c, 0) < n; i = (i + 1) % rows) counts[i]! += 1;
  // Fill by angle, so yes, no and not voting each read as one block from left to right.
  const seats = radii
    .flatMap((r, k) => arc(counts[k]!, r).map((p, i) => ({ x: p.x + radii[0]! - r, y: p.y + radii[0]! - r, angle: i / Math.max(1, counts[k]! - 1), k })))
    .sort((a, b) => a.angle - b.angle || a.k - b.k);
  return { size, seats };
}

/** Top-left corners of n seats spread evenly over a half circle, left to right. */
function arc(n: number, r: number) {
  return Array.from({ length: n }, (_, i) => {
    const a = Math.PI - (Math.PI * i) / Math.max(1, n - 1);
    return { x: r + r * Math.cos(a), y: r - r * Math.sin(a) };
  });
}

const styles = StyleSheet.create({
  dot: { position: 'absolute' },
  you: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
});
