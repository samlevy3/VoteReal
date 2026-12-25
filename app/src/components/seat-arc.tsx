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
  // Seats shrink to fit bigger councils without touching.
  const size = Math.min(24, (Math.PI * (width / 2 - 12)) / n - 4);
  const radius = (width - size) / 2;
  const you = 36;
  return (
    <View style={{ width, height: radius + size + 6, alignSelf: 'center' }} aria-hidden>
      {arc(n, radius).map((p, i) => {
        const s = seats[i]!;
        return (
          <View
            key={i}
            style={[
              styles.dot,
              { left: p.x, top: p.y, width: size, height: size, borderRadius: size / 2, borderWidth: s === 'other' ? 0 : 3, borderColor: theme.text },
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
