import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { CompanyBadge } from '@/components/CompanyBadge';
import { ScanImage } from '@/components/ScanImage';
import { Card, ConfidenceBar, Disclaimer, PrimaryButton, RiskPill, SectionTitle } from '@/components/ui';
import { isDemoResult } from '@/services/analysis';
import { useApp } from '@/store/AppStore';
import { colors, gradients, radius } from '@/theme';
import type { Scan } from '@/types';
import { formatDateTime, scanCode } from '@/utils';

const barColors = [colors.primary, colors.teal, colors.textFaint];

function summary(scan: Scan) {
  const preds = scan.predictions.map((p) => `• ${p.label}: ${Math.round(p.confidence * 100)}%`).join('\n');
  return (
    `SkinClin AI scan ${scanCode(scan.id)}\n${formatDateTime(scan.createdAt)} · ${scan.bodyArea}\n\n` +
    `Top predictions:\n${preds}\n\nModel focus: ${scan.features.map((f) => (f.weight === undefined ? f.feature : `${f.feature} ${Math.round(f.weight * 100)}%`)).join('; ')}\n\n` +
    (isDemoResult(scan) ? 'NOTE: this was a simulated demo result.\n\n' : '') +
    'AI-assisted screening for informational purposes only. Not a medical diagnosis.'
  );
}

export default function ResultScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getScan, removeScan, cloud } = useApp();
  const scan = getScan(id);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<'heatmap' | 'original'>('heatmap');
  const imgW = width - 40;

  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));

  if (!scan) {
    return (
      <SafeAreaView style={[styles.missing]}>
        <Ionicons name="document-outline" size={40} color={colors.textFaint} />
        <Text style={styles.missingText}>This scan is no longer available.</Text>
        <PrimaryButton label="Back to home" onPress={() => router.replace('/home')} />
      </SafeAreaView>
    );
  }

  const top = scan.predictions[0];
  const share = () => Share.share({ message: summary(scan) });
  const confirmDelete = () =>
    Alert.alert('Delete scan?', (cloud ? 'The photo and its analysis will be removed from this device and your account.' : 'The photo and its analysis will be removed from this device.'), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          back();
          await removeScan(scan.id);
        },
      },
    ]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <View style={styles.nav}>
        <Pressable onPress={back} style={styles.navBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <View style={{ alignItems: 'center' }}>
          <Text style={styles.navTitle}>Analysis Result</Text>
          <Text style={styles.navSub}>{scanCode(scan.id)}</Text>
        </View>
        <Pressable onPress={share} style={styles.navBtn}>
          <Ionicons name="share-outline" size={20} color={colors.text} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 40 + insets.bottom }]} showsVerticalScrollIndicator={false}>
        <View>
          <ScanImage uri={scan.imageUri} width={imgW} height={imgW * 0.78} cam={scan.cam} camSize={scan.camSize} showHeatmap={view === 'heatmap'} radius={radius.xl} />
          <View style={styles.toggle}>
            {(['heatmap', 'original'] as const).map((v) => (
              <Pressable key={v} onPress={() => setView(v)} style={[styles.toggleBtn, view === v && styles.toggleActive]}>
                <Text style={[styles.toggleText, view === v && { color: colors.navy }]}>{v === 'heatmap' ? 'AI Heatmap' : 'Original'}</Text>
              </Pressable>
            ))}
          </View>
          {view === 'heatmap' && (
            <View style={styles.legend}>
              <Text style={styles.legendText}>Low</Text>
              <LinearGradient colors={['#1E6BFF', '#3DDC84', '#FFE600', '#FF8A00', '#FF1E1E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.legendBar} />
              <Text style={styles.legendText}>High</Text>
            </View>
          )}
        </View>

        <Card style={{ marginTop: -36, marginHorizontal: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.caption}>Most likely condition</Text>
              <Text style={styles.condition}>{top.label}</Text>
              <Text style={styles.meta}>
                {scan.bodyArea} · {formatDateTime(scan.createdAt)}
              </Text>
            </View>
            <View style={styles.ring}>
              <Text style={styles.ringValue}>{Math.round(top.confidence * 100)}%</Text>
              <Text style={styles.ringLabel}>match</Text>
            </View>
          </View>
          <View style={styles.tagsRow}>
            <RiskPill risk={scan.risk} />
            <View style={[styles.tag, scan.quality !== 'Good' && { backgroundColor: colors.warningSoft }]}>
              <Ionicons name="image-outline" size={12} color={scan.quality === 'Good' ? colors.primary : colors.warning} />
              <Text style={[styles.tagText, scan.quality !== 'Good' && { color: colors.warning }]}>Image quality: {scan.quality}</Text>
            </View>
            {isDemoResult(scan) && (
              <View style={[styles.tag, { backgroundColor: colors.violetSoft }]}>
                <Ionicons name="flask-outline" size={12} color={colors.violet} />
                <Text style={[styles.tagText, { color: colors.violet }]}>Simulated result</Text>
              </View>
            )}
          </View>
        </Card>

        <View style={{ marginTop: 24 }}>
          <SectionTitle title="Top predictions" />
          <Card>
            {scan.predictions.map((p, i) => (
              <View key={p.label} style={{ marginTop: i ? 14 : 0 }}>
                <View style={styles.predRow}>
                  <Text style={[styles.predLabel, i === 0 && { fontWeight: '700', color: colors.text }]}>{p.label}</Text>
                  <Text style={styles.predValue}>{Math.round(p.confidence * 100)}%</Text>
                </View>
                <ConfidenceBar value={p.confidence} color={barColors[i]} />
              </View>
            ))}
          </Card>
        </View>

        <View style={{ marginTop: 24 }}>
          <SectionTitle title="Why the AI thinks so" />
          <Card>
            <Text style={styles.explainIntro}>
              The Grad-CAM heatmap highlights the regions that most influenced the prediction. What the model focused on:
            </Text>
            {scan.features.map((e) => (
              <View key={e.feature} style={styles.featureRow}>
                <View style={styles.featureDot} />
                <Text style={styles.featureText}>{e.feature}</Text>
                {e.weight !== undefined && <Text style={styles.featureWeight}>{Math.round(e.weight * 100)}%</Text>}
              </View>
            ))}
            <Text style={styles.modelMeta}>
              {scan.model} · {scan.inferenceMs} ms
            </Text>
          </Card>
        </View>

        <Pressable onPress={() => router.push({ pathname: '/assistant', params: { scanId: scan.id } })} style={{ marginTop: 20 }}>
          <LinearGradient colors={gradients.ai} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.askCard}>
            <View style={styles.askIcon}>
              <Ionicons name="sparkles" size={20} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.askTitle}>Have questions about this result?</Text>
              <Text style={styles.askSub}>Ask the AI assistant, with answers referenced to dermatology textbooks.</Text>
            </View>
            <Ionicons name="arrow-forward" size={20} color="#fff" />
          </LinearGradient>
        </Pressable>

        <View style={{ marginTop: 16, gap: 12 }}>
          <PrimaryButton label="Share with my dermatologist" icon="medkit-outline" onPress={share} />
          <Disclaimer text="SkinClin AI provides AI-assisted screening for informational purposes only. It is not a medical diagnosis. Always consult a licensed dermatologist." />
          <Pressable onPress={confirmDelete} style={styles.deleteBtn}>
            <Ionicons name="trash-outline" size={16} color={colors.danger} />
            <Text style={styles.deleteText}>Delete this scan</Text>
          </Pressable>
          <View style={styles.companyCard}>
            <CompanyBadge width={130} />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 40, backgroundColor: colors.bg },
  missingText: { fontSize: 15, color: colors.textMuted, marginBottom: 6 },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 8 },
  navBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  navTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
  navSub: { fontSize: 11, color: colors.textFaint, fontWeight: '600', marginTop: 1 },
  scroll: { padding: 20, paddingTop: 8, paddingBottom: 40 },
  toggle: { position: 'absolute', top: 12, left: 12, flexDirection: 'row', backgroundColor: 'rgba(6,16,40,0.55)', borderRadius: radius.pill, padding: 3 },
  toggleBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill },
  toggleActive: { backgroundColor: '#fff' },
  toggleText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  legend: { position: 'absolute', top: 14, right: 12, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(6,16,40,0.55)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill },
  legendBar: { width: 54, height: 6, borderRadius: 3 },
  legendText: { color: '#fff', fontSize: 10, fontWeight: '600' },
  caption: { fontSize: 12, color: colors.textMuted, fontWeight: '600' },
  condition: { fontSize: 22, fontWeight: '800', color: colors.text, marginTop: 2, letterSpacing: -0.4 },
  meta: { fontSize: 13, color: colors.textMuted, marginTop: 4 },
  ring: { width: 72, height: 72, borderRadius: 36, borderWidth: 6, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  ringValue: { fontSize: 18, fontWeight: '800', color: colors.primaryDark },
  ringLabel: { fontSize: 10, color: colors.textMuted, marginTop: -2 },
  tagsRow: { flexDirection: 'row', gap: 8, marginTop: 14, flexWrap: 'wrap' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.primarySoft, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  tagText: { fontSize: 12, fontWeight: '600', color: colors.primary },
  predRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6, gap: 8 },
  predLabel: { fontSize: 14, color: colors.textMuted, flex: 1 },
  predValue: { fontSize: 14, fontWeight: '700', color: colors.text },
  explainIntro: { fontSize: 14, color: colors.textMuted, lineHeight: 20, marginBottom: 10 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  featureDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF6A00' },
  featureText: { flex: 1, fontSize: 14, color: colors.text, fontWeight: '500' },
  featureWeight: { fontSize: 13, fontWeight: '700', color: colors.warning },
  modelMeta: { fontSize: 11, color: colors.textFaint, marginTop: 8 },
  askCard: { borderRadius: radius.lg, padding: 16, flexDirection: 'row', gap: 12, alignItems: 'center' },
  askIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  askTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  askSub: { color: '#E4DBFF', fontSize: 12.5, marginTop: 2, lineHeight: 17 },
  deleteBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10 },
  deleteText: { color: colors.danger, fontWeight: '600', fontSize: 14 },
  companyCard: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: 14, borderWidth: 1, borderColor: colors.border },
});
