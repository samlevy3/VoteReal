import { useEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View, type ScrollViewProps, type ViewProps } from 'react-native';
import { SafeAreaView, useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';

import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { ThemedText } from './themed-text';

export function Screen({
  children,
  scroll = true,
  edges = ['top', 'left', 'right'],
  footer,
  topKey,
  footerAboveTabs = true,
  ...rest
}: { children: ReactNode; scroll?: boolean; edges?: Edge[]; /** Stays in view above the tab bar. */ footer?: ReactNode; /** Scrolls back to the top when this changes. */ topKey?: string; /** False on screens without the tab bar. */ footerAboveTabs?: boolean } & ScrollViewProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ y: 0, animated: false });
  }, [topKey]);
  const inner = <View style={styles.inner}>{children}</View>;
  return (
    <SafeAreaView edges={edges} style={[styles.screen, { backgroundColor: theme.background }]}>
      {scroll ? (
        <ScrollView ref={scroller} contentContainerStyle={[styles.scroll, footer ? { paddingBottom: Spacing.four } : null]} {...rest}>
          {inner}
        </ScrollView>
      ) : (
        <View style={[styles.scroll, { flex: 1 }]}>{inner}</View>
      )}
      {footer ? (
        <View style={[styles.footer, { backgroundColor: theme.background, borderTopColor: theme.border, paddingBottom: footerAboveTabs ? BottomTabInset + (Platform.OS === 'ios' ? insets.bottom : 0) : insets.bottom + Spacing.three }]}>
          <View style={styles.footerInner}>{footer}</View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

export function Card({ style, ...rest }: ViewProps) {
  const theme = useTheme();
  return (
    <View
      style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.border }, style]}
      {...rest}
    />
  );
}

type ButtonVariant = 'primary' | 'yes' | 'no' | 'secondary' | 'ghost';

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  style,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  style?: ViewProps['style'];
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const bg = {
    primary: theme.brand,
    // Yes and No look the same on purpose, so the design doesn't lean either way.
    yes: theme.text,
    no: theme.text,
    secondary: theme.backgroundSelected,
    ghost: 'transparent',
  }[variant];
  const fg = { primary: theme.brandText, yes: theme.background, no: theme.background, secondary: theme.text, ghost: theme.accent }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <ThemedText style={[styles.buttonText, { color: fg }]}>{label}</ThemedText>
      )}
    </Pressable>
  );
}

type Tone = 'neutral' | 'yes' | 'no' | 'accent';

export function Pill({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const theme = useTheme();
  const colors: Record<Tone, [string, string]> = {
    neutral: [theme.neutralSoft, theme.textSecondary],
    yes: [theme.yesSoft, theme.yes],
    no: [theme.noSoft, theme.no],
    accent: [theme.neutralSoft, theme.accent],
  };
  const [bg, fg] = colors[tone];
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <ThemedText style={[styles.pillText, { color: fg }]}>{label}</ThemedText>
    </View>
  );
}

export function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T | undefined;
  onChange: (v: T) => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.chips} accessibilityRole="radiogroup">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onChange(o.value)}
            style={[
              styles.chip,
              {
                backgroundColor: selected ? theme.text : theme.backgroundElement,
                borderColor: selected ? theme.text : theme.border,
              },
            ]}>
            <ThemedText type="small" style={{ color: selected ? theme.background : theme.text }}>
              {o.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const theme = useTheme();
  const initials = name
    .split(/\s+/)
    .filter((p) => /^[A-Za-z]/.test(p))
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.backgroundSelected }]}>
      <ThemedText style={{ fontSize: size * 0.38, fontWeight: 700, color: theme.textSecondary }}>{initials}</ThemedText>
    </View>
  );
}

export function Meter({ value, tone = 'accent' }: { value: number; tone?: 'accent' | 'yes' | 'no' }) {
  const theme = useTheme();
  const color = { accent: theme.brand, yes: theme.yes, no: theme.no }[tone];
  return (
    <View style={[styles.meter, { backgroundColor: theme.backgroundSelected }]}>
      <View style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, height: '100%', backgroundColor: color, borderRadius: 4 }} />
    </View>
  );
}

export function Loading() {
  const theme = useTheme();
  return (
    <View style={styles.center}>
      <ActivityIndicator color={theme.textSecondary} />
    </View>
  );
}

export function Empty({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <ThemedText type="heading" style={{ textAlign: 'center' }}>
        {title}
      </ThemedText>
      {body ? (
        <ThemedText themeColor="textSecondary" style={{ textAlign: 'center' }}>
          {body}
        </ThemedText>
      ) : null}
      {children}
    </View>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.error, { backgroundColor: theme.noSoft }]}>
      <ThemedText type="small" style={{ color: theme.no, flex: 1 }}>
        {message}
      </ThemedText>
      {onRetry ? <Button label="Retry" variant="ghost" onPress={onRetry} /> : null}
    </View>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <ThemedText type="smallBold" themeColor="textSecondary" style={styles.sectionLabel}>
      {children}
    </ThemedText>
  );
}

export const formatDate = (iso: string | null) =>
  iso
    ? new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
    : '';

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { paddingHorizontal: Spacing.three, paddingBottom: BottomTabInset + Spacing.five, paddingTop: Spacing.three },
  inner: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', gap: Spacing.three, flexGrow: 1 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.two, paddingHorizontal: Spacing.three },
  footerInner: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: Spacing.three, gap: Spacing.two },
  button: { minHeight: 52, borderRadius: 26, paddingHorizontal: Spacing.four, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 17, fontWeight: 700 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' },
  pillText: { fontSize: 12, lineHeight: 16, fontWeight: 700, letterSpacing: 0.2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 6 },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  meter: { height: 8, borderRadius: 4, overflow: 'hidden', width: '100%' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: Spacing.six },
  empty: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.six, paddingHorizontal: Spacing.four },
  error: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  sectionLabel: { textTransform: 'uppercase', letterSpacing: 0.8, fontSize: 12, marginTop: Spacing.two },
});
