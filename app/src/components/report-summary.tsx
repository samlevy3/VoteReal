import { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP_FONT } from '@/constants/fonts';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { reportSummary, type ReportReason } from '@/lib/data';

import { ThemedText } from './themed-text';
import { Button } from './ui';

const REASONS: { id: ReportReason; label: string }[] = [
  { id: 'inaccurate', label: 'It says something the bill doesn’t' },
  { id: 'missing', label: 'It leaves out something important' },
  { id: 'tags', label: 'The topics or groups are wrong' },
  { id: 'unclear', label: 'It’s hard to understand' },
  { id: 'other', label: 'Something else' },
];

/** "Something wrong?" link under an AI summary, opening a short report form. */
export function ReportSummaryLink({ billId }: { billId: string }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  if (sent) {
    return (
      <ThemedText type="small" themeColor="textSecondary">
        Thanks, we’ll take a look.
      </ThemedText>
    );
  }
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={{ minHeight: 44, justifyContent: 'center' }}>
        <ThemedText type="small" style={{ color: theme.accent }}>
          Something wrong?
        </ThemedText>
      </Pressable>
      <ReportSheet billId={billId} visible={open} onClose={() => setOpen(false)} onSent={() => setSent(true)} />
    </>
  );
}

function ReportSheet({ billId, visible, onClose, onSent }: { billId: string; visible: boolean; onClose: () => void; onSent: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!reason) return;
    setBusy(true);
    setError(null);
    try {
      await reportSummary(billId, reason, note);
      onClose();
      onSent();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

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
            { backgroundColor: theme.background, paddingTop: Platform.OS === 'ios' ? Spacing.four : insets.top + Spacing.four, paddingBottom: insets.bottom + Spacing.four },
          ]}>
          <View style={styles.header}>
            <ThemedText type="subtitle" style={{ fontSize: 24 }} accessibilityRole="header">
              What’s wrong?
            </ThemedText>
            <Pressable accessibilityRole="button" onPress={onClose} hitSlop={8}>
              <ThemedText style={{ color: theme.accent }}>Cancel</ThemedText>
            </Pressable>
          </View>
          <ThemedText themeColor="textSecondary">
            Reports go to the person who runs Open Seat. If several signed-in people say a summary is wrong, it’s hidden until it’s fixed.
          </ThemedText>

          <View accessibilityRole="radiogroup" style={{ gap: Spacing.two }}>
            {REASONS.map((r) => {
              const on = reason === r.id;
              return (
                <Pressable
                  key={r.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setReason(r.id)}
                  style={[styles.option, { borderColor: on ? theme.accent : theme.border, backgroundColor: theme.backgroundElement }]}>
                  <View style={[styles.radio, { borderColor: on ? theme.accent : theme.border }]}>
                    {on ? <View style={[styles.radioDot, { backgroundColor: theme.accent }]} /> : null}
                  </View>
                  <ThemedText style={{ flex: 1 }}>{r.label}</ThemedText>
                </Pressable>
              );
            })}
          </View>

          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="What should it say? (optional)"
            placeholderTextColor={theme.textSecondary}
            multiline
            maxLength={1000}
            accessibilityLabel="Details, optional"
            style={[styles.note, { color: theme.text, borderColor: theme.border, backgroundColor: theme.backgroundElement }]}
          />
          {error ? (
            <ThemedText type="small" style={{ color: theme.no }}>
              {error}
            </ThemedText>
          ) : null}
          <Button label={busy ? 'Sending…' : 'Send report'} onPress={submit} disabled={!reason || busy} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  sheet: { flex: 1, width: '100%', maxWidth: 640, paddingHorizontal: Spacing.four, gap: Spacing.three, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  option: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, borderWidth: 1, borderRadius: 12, padding: Spacing.three },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  note: { fontFamily: APP_FONT, minHeight: 88, borderWidth: 1, borderRadius: 12, padding: Spacing.three, fontSize: 16, textAlignVertical: 'top' },
});
