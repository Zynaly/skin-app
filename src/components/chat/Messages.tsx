import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Alert, Animated, Easing, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { CompanyMark } from '@/components/CompanyBadge';
import { assistantLive } from '@/services/assistant';
import { colors } from '@/theme';
import type { ChatMessage } from '@/types';

export function Avatar() {
  return (
    <View style={styles.avatar}>
      <CompanyMark size={22} />
    </View>
  );
}

export function UserMessage({ m }: { m: ChatMessage }) {
  return (
    <View style={styles.userRow}>
      <View style={styles.userBubble}>
        <Text style={styles.userText} selectable>
          {m.text}
        </Text>
      </View>
    </View>
  );
}

export function TypingIndicator({ label }: { label: string }) {
  const [dots] = useState(() => [new Animated.Value(0.3), new Animated.Value(0.3), new Animated.Value(0.3)]);
  useEffect(() => {
    const loops = dots.map((d, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 160),
          Animated.timing(d, { toValue: 1, duration: 320, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(d, { toValue: 0.3, duration: 320, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.delay(320 - i * 160),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [dots]);

  return (
    <View style={styles.assistantRow}>
      <Avatar />
      <View style={styles.typing}>
        <View style={{ flexDirection: 'row', gap: 5 }}>
          {dots.map((d, i) => (
            <Animated.View key={i} style={[styles.dot, { opacity: d, transform: [{ scale: d.interpolate({ inputRange: [0.3, 1], outputRange: [0.8, 1.15] }) }] }]} />
          ))}
        </View>
        <Text style={styles.typingLabel}>{label}</Text>
      </View>
    </View>
  );
}

/** Reveals `text` progressively. Remount per message (key = id) so state resets naturally. */
function useTypewriter(text: string, enabled: boolean) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const step = Math.max(2, Math.ceil(text.length / 80));
    const id = setInterval(() => setShown((n) => Math.min(text.length, n + step)), 18);
    return () => clearInterval(id);
  }, [text, enabled]);
  return enabled ? { text: text.slice(0, shown), done: shown >= text.length } : { text, done: true };
}

interface AssistantProps {
  m: ChatMessage;
  /** Reveal with a typing effect (only for an answer that just arrived). */
  animate: boolean;
  isLast: boolean;
  onFeedback(value: 'up' | 'down'): void;
  onRegenerate(): void;
}

export function AssistantMessage({ m, animate, isLast, onFeedback, onRegenerate }: AssistantProps) {
  const { text, done } = useTypewriter(m.text, animate);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    const parts = [m.text, ...(m.bullets ?? []).map((b) => `• ${b}`), ...(m.references ?? []).map((r) => `[${r.source}] ${r.url ?? r.detail}`)];
    await Clipboard.setStringAsync(parts.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <View style={styles.assistantRow}>
      <Avatar />
      <View style={{ flex: 1 }}>
        {m.urgent && (
          <View style={styles.urgent}>
            <Ionicons name="warning" size={15} color={colors.danger} />
            <Text style={styles.urgentText}>Seek medical care promptly</Text>
          </View>
        )}

        <Text style={styles.assistantText} selectable>
          {text}
        </Text>

        {done && (
          <>
            {!!m.bullets?.length && (
              <View style={{ marginTop: 10, gap: 7 }}>
                {m.bullets.map((b) => (
                  <View key={b} style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={styles.bullet} />
                    <Text style={[styles.assistantText, { flex: 1 }]} selectable>
                      {b}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {!!m.medications?.length && (
              <View style={styles.block}>
                <Text style={styles.blockTitle}>Commonly used treatments</Text>
                {m.medications.map((med) => (
                  <View key={med.name} style={styles.med}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.medName}>{med.name}</Text>
                      <Text style={styles.medNote}>{med.note}</Text>
                    </View>
                    <View style={[styles.medTag, med.kind === 'rx' ? styles.rx : styles.otc]}>
                      <Text style={[styles.medTagText, { color: med.kind === 'rx' ? colors.danger : colors.success }]}>{med.kind === 'rx' ? 'Prescription' : 'OTC'}</Text>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {!!m.references?.length && (
              <View style={styles.block}>
                <Text style={styles.blockTitle}>Sources</Text>
                <View style={styles.chips}>
                  {m.references.map((r, i) => (
                    <Pressable
                      key={r.source + r.detail}
                      style={({ pressed }) => [styles.chip, pressed && { opacity: 0.6 }]}
                      onPress={() => (r.url ? Linking.openURL(r.url).catch(() => Alert.alert('Could not open the link', r.url)) : Alert.alert(r.source, r.detail))}
                    >
                      <View style={styles.chipNum}>
                        <Text style={styles.chipNumText}>{i + 1}</Text>
                      </View>
                      <View style={{ flexShrink: 1 }}>
                        <Text style={styles.chipTitle} numberOfLines={1}>
                          {r.source}
                        </Text>
                        <Text style={styles.chipDetail} numberOfLines={1}>
                          {r.detail}
                        </Text>
                      </View>
                      {r.url && <Ionicons name="open-outline" size={14} color={colors.primary} />}
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            {assistantLive && m.grounded === false && !m.urgent && <Text style={styles.ungrounded}>General guidance: no reference passage was found for this answer.</Text>}

            <View style={styles.actions}>
              <ActionBtn icon={copied ? 'checkmark' : 'copy-outline'} label="Copy" active={copied} onPress={copy} />
              <ActionBtn icon={m.feedback === 'up' ? 'thumbs-up' : 'thumbs-up-outline'} label="Good answer" active={m.feedback === 'up'} onPress={() => onFeedback('up')} />
              <ActionBtn icon={m.feedback === 'down' ? 'thumbs-down' : 'thumbs-down-outline'} label="Bad answer" active={m.feedback === 'down'} onPress={() => onFeedback('down')} />
              {isLast && <ActionBtn icon="refresh" label="Regenerate" onPress={onRegenerate} />}
            </View>
          </>
        )}
      </View>
    </View>
  );
}

function ActionBtn({ icon, label, onPress, active }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress(): void; active?: boolean }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityLabel={label} style={({ pressed }) => [styles.actionBtn, pressed && { backgroundColor: '#EEF2F8' }]}>
      <Ionicons name={icon} size={17} color={active ? colors.primary : colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, marginTop: 1 },
  userRow: { alignItems: 'flex-end', marginBottom: 22, paddingLeft: 48 },
  userBubble: { backgroundColor: '#EEF2F8', borderRadius: 22, borderBottomRightRadius: 8, paddingHorizontal: 16, paddingVertical: 11 },
  userText: { fontSize: 15.5, lineHeight: 22, color: colors.text },
  assistantRow: { flexDirection: 'row', gap: 12, marginBottom: 26 },
  assistantText: { fontSize: 15.5, lineHeight: 24, color: colors.text },
  bullet: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.textMuted, marginTop: 10 },
  urgent: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.dangerSoft, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, alignSelf: 'flex-start', marginBottom: 10 },
  urgentText: { color: colors.danger, fontWeight: '700', fontSize: 13 },
  block: { marginTop: 16 },
  blockTitle: { fontSize: 12, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 8 },
  med: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F7F9FC', borderRadius: 14, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: '#EDF0F5' },
  medName: { fontSize: 14.5, fontWeight: '600', color: colors.text },
  medNote: { fontSize: 12.5, color: colors.textMuted, marginTop: 2 },
  medTag: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
  otc: { backgroundColor: colors.successSoft },
  rx: { backgroundColor: colors.dangerSoft },
  medTagText: { fontSize: 11, fontWeight: '700' },
  chips: { gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  chipNum: { width: 22, height: 22, borderRadius: 7, backgroundColor: colors.violetSoft, alignItems: 'center', justifyContent: 'center' },
  chipNumText: { fontSize: 11, fontWeight: '800', color: colors.violet },
  chipTitle: { fontSize: 13.5, fontWeight: '600', color: colors.text },
  chipDetail: { fontSize: 11.5, color: colors.textMuted, marginTop: 1 },
  ungrounded: { fontSize: 12, color: colors.textMuted, marginTop: 14, fontStyle: 'italic' },
  actions: { flexDirection: 'row', gap: 4, marginTop: 8, marginLeft: -8 },
  actionBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  typing: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.textMuted },
  typingLabel: { fontSize: 13, color: colors.textMuted },
});
