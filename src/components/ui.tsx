import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Risk } from '@/types';
import { colors, gradients, radius, shadow } from '@/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function PrimaryButton({ label, icon, onPress }: { label: string; icon?: IconName; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [shadow.lifted, { opacity: pressed ? 0.9 : 1, borderRadius: radius.md }]}>
      <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.primaryBtn}>
        <Text style={styles.primaryLabel}>{label}</Text>
        {icon && <Ionicons name={icon} size={18} color="#fff" />}
      </LinearGradient>
    </Pressable>
  );
}

const riskStyle: Record<Risk, { fg: string; bg: string; label: string }> = {
  low: { fg: colors.success, bg: colors.successSoft, label: 'Low concern' },
  moderate: { fg: colors.warning, bg: colors.warningSoft, label: 'Monitor' },
  high: { fg: colors.danger, bg: colors.dangerSoft, label: 'See a doctor' },
};

export function RiskPill({ risk }: { risk: Risk }) {
  const s = riskStyle[risk];
  return (
    <View style={[styles.pill, { backgroundColor: s.bg }]}>
      <View style={[styles.dot, { backgroundColor: s.fg }]} />
      <Text style={[styles.pillText, { color: s.fg }]}>{s.label}</Text>
    </View>
  );
}

export function ConfidenceBar({ value, color = colors.primary }: { value: number; color?: string }) {
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${Math.round(value * 100)}%`, backgroundColor: color }]} />
    </View>
  );
}

export function Disclaimer({ text, dark }: { text: string; dark?: boolean }) {
  return (
    <View style={[styles.disclaimer, dark && { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
      <Ionicons name="shield-checkmark-outline" size={14} color={dark ? '#9DB4E0' : colors.textMuted} />
      <Text style={[styles.disclaimerText, dark && { color: '#9DB4E0' }]}>{text}</Text>
    </View>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: string }) {
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {action && <Text style={styles.sectionAction}>{action}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  primaryBtn: {
    height: 54,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryLabel: { color: '#fff', fontSize: 16, fontWeight: '700', letterSpacing: 0.2 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontSize: 12, fontWeight: '700' },
  track: { height: 8, borderRadius: 4, backgroundColor: '#EEF2F8', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
  disclaimer: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: '#F1F4F9',
    borderRadius: radius.sm,
    padding: 10,
  },
  disclaimerText: { flex: 1, fontSize: 11.5, lineHeight: 16, color: colors.textMuted },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
  sectionAction: { fontSize: 13, fontWeight: '600', color: colors.primary },
});
