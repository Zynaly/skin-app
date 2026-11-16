import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Card, ConfidenceBar, Disclaimer, PrimaryButton } from '@/components/ui';
import { assistantLive } from '@/services/assistant';
import { deleteKb, downloadKb, getKbStatus, kbSourceConfigured, loadKb, subscribeKbStatus } from '@/services/rag/store';
import { colors, radius } from '@/theme';

const facts = [
  { icon: 'book-outline', text: 'Reference passages from trusted medical sources, searched on your phone' },
  { icon: 'chatbubble-ellipses-outline', text: 'The assistant quotes them and links to the source in its answers' },
  { icon: 'lock-closed-outline', text: 'Everything stays on this device, even offline' },
] as const;

export default function KnowledgeScreen() {
  const kb = useSyncExternalStore(subscribeKbStatus, getKbStatus);
  const insets = useSafeAreaInsets();
  const abort = useRef<AbortController | null>(null);
  useEffect(() => void loadKb(), []);

  const start = () =>
    Alert.alert(
      'Download an updated library?',
      'This downloads a newer set of reference passages to your phone (needs internet; use Wi-Fi for large files). Nothing from your phone is uploaded.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Download',
          onPress: () => {
            abort.current = new AbortController();
            downloadKb(abort.current.signal).catch((e) => Alert.alert('Download failed', e instanceof Error ? e.message : 'Please try again.'));
          },
        },
      ],
    );

  const remove = () =>
    Alert.alert('Remove the downloaded update?', 'The assistant will go back to the library built into the app.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: deleteKb },
    ]);

  const downloading = kb.state === 'downloading';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <View style={styles.nav}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} style={styles.navBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <Text style={styles.navTitle}>Medical Library</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 40 + insets.bottom }]}>
        <View style={styles.hero}>
          <View style={styles.heroIcon}>
            <Ionicons name="library" size={30} color={colors.violet} />
          </View>
          <Text style={styles.title}>Answers with references</Text>
          <Text style={styles.sub}>The assistant grounds its answers in this library and cites the sources it used.</Text>
        </View>

        <Card style={{ gap: 14 }}>
          {facts.map((f) => (
            <View key={f.text} style={styles.fact}>
              <View style={styles.factIcon}>
                <Ionicons name={f.icon} size={18} color={colors.primary} />
              </View>
              <Text style={styles.factText}>{f.text}</Text>
            </View>
          ))}
        </Card>

        <Card style={{ marginTop: 16 }}>
          {kb.state === 'ready' && (
            <>
              <View style={styles.statusRow}>
                <Ionicons name="checkmark-circle" size={22} color={colors.success} />
                <Text style={styles.statusTitle}>{kb.source === 'downloaded' ? 'Updated library installed' : 'Built into the app'}</Text>
              </View>
              <Text style={styles.meta}>
                {kb.passages?.toLocaleString()} passages · {((kb.sizeBytes ?? 0) / 1e6).toFixed(1)} MB
              </Text>
              {kb.books?.map((b) => (
                <Text key={b} style={styles.book}>
                  • {b}
                </Text>
              ))}
              {kb.source === 'downloaded' ? (
                <Pressable onPress={remove} style={styles.delete}>
                  <Ionicons name="trash-outline" size={16} color={colors.danger} />
                  <Text style={styles.deleteText}>Remove the update</Text>
                </Pressable>
              ) : (
                kbSourceConfigured && (
                  <View style={{ marginTop: 14 }}>
                    <PrimaryButton label="Download an updated library" icon="cloud-download-outline" onPress={start} />
                  </View>
                )
              )}
            </>
          )}

          {downloading && (
            <>
              <Text style={styles.statusTitle}>Downloading…</Text>
              <View style={{ marginVertical: 10 }}>
                <ConfidenceBar value={kb.progress ?? 0.05} color={colors.violet} />
              </View>
              <Text style={styles.meta}>{kb.detail}</Text>
              <Pressable onPress={() => abort.current?.abort()} style={styles.delete}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
            </>
          )}

          {(kb.state === 'error' || kb.state === 'not-downloaded') && (
            <>
              {kb.state === 'error' && (
                <View style={styles.error}>
                  <Ionicons name="alert-circle" size={16} color={colors.danger} />
                  <Text style={styles.errorText}>{kb.detail}</Text>
                </View>
              )}
              {kbSourceConfigured && <PrimaryButton label="Download the library" icon="cloud-download-outline" onPress={start} />}
            </>
          )}

          {kb.state === 'not-configured' && (
            <Text style={styles.meta}>
              {Platform.OS === 'web' ? 'The medical library is available in the phone app.' : 'The medical library is not available in this version of the app.'}
            </Text>
          )}
        </Card>

        {!assistantLive && (
          <View style={{ marginTop: 16 }}>
            <Disclaimer text="The assistant is in demo mode (no Gemini key), so it will not use the library yet." />
          </View>
        )}
        <View style={{ marginTop: 16 }}>
          <Disclaimer text="Reference passages support but never replace professional medical advice." />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 8 },
  navBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  navTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
  scroll: { padding: 20, paddingBottom: 40 },
  hero: { alignItems: 'center', marginBottom: 20 },
  heroIcon: { width: 64, height: 64, borderRadius: 20, backgroundColor: colors.violetSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  title: { fontSize: 22, fontWeight: '800', color: colors.text },
  sub: { fontSize: 14, color: colors.textMuted, textAlign: 'center', marginTop: 6, lineHeight: 20, paddingHorizontal: 12 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  factIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  factText: { flex: 1, fontSize: 14, color: colors.text, lineHeight: 19 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
  meta: { fontSize: 13, color: colors.textMuted, marginTop: 4, lineHeight: 19 },
  book: { fontSize: 13, color: colors.text, marginTop: 6 },
  delete: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, marginTop: 8 },
  deleteText: { color: colors.danger, fontWeight: '600', fontSize: 14 },
  cancelText: { color: colors.textMuted, fontWeight: '600', fontSize: 14 },
  error: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: colors.dangerSoft, borderRadius: radius.sm, padding: 10, marginBottom: 14 },
  errorText: { flex: 1, color: colors.danger, fontSize: 13, fontWeight: '500' },
});
