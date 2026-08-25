import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  backgroundDiagnostics,
  disableBackgroundIndexing,
  enableBackgroundIndexing,
  registerBackgroundIndexing,
  triggerBackgroundIndexForTesting,
  type BackgroundDiagnostics,
} from './src/background';
import { runBenchmark, type BenchmarkReport } from './src/benchmark';
import { clearPhotoIndex, indexedPhotoCount } from './src/database';
import { indexLibrary, ocrIndexingEnabled } from './src/indexer';
import {
  manageLimitedPhotoAccess,
  photoAccessStatus,
} from './src/mediaLibrary';
import { searchLibrary } from './src/search';
import type { IndexProgress, PhotoAccess, SearchResult } from './src/types';

export default function App() {
  const [photoCount, setPhotoCount] = useState(0);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [progress, setProgress] = useState<IndexProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloadCloudAssets, setDownloadCloudAssets] = useState(false);
  const [enableOcr, setEnableOcr] = useState(false);
  const [photoAccess, setPhotoAccess] = useState<PhotoAccess>('none');
  const [backgroundInfo, setBackgroundInfo] = useState<BackgroundDiagnostics | null>(null);
  const [benchmark, setBenchmark] = useState<BenchmarkReport | null>(null);
  const [selectedResult, setSelectedResult] = useState<SearchResult | null>(null);
  const [privacyVisible, setPrivacyVisible] = useState(false);
  const [message, setMessage] = useState('Your photos and embeddings stay on this device.');

  useEffect(() => {
    void indexedPhotoCount().then(setPhotoCount).catch((error: unknown) => setMessage(errorMessage(error)));
    void ocrIndexingEnabled().then(setEnableOcr).catch(() => undefined);
    void photoAccessStatus().then(setPhotoAccess).catch(() => undefined);
    void registerBackgroundIndexing()
      .then(backgroundDiagnostics)
      .then(setBackgroundInfo)
      .catch(() => {
        // Foreground indexing remains available if the OS restricts background work.
      });
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void photoAccessStatus().then(setPhotoAccess).catch(() => undefined);
        void backgroundDiagnostics().then(setBackgroundInfo).catch(() => undefined);
      }
    });
    return () => subscription.remove();
  }, []);

  async function refreshIndex(): Promise<void> {
    setBusy(true);
    setMessage('Loading the on-device model…');
    try {
      const summary = await indexLibrary(
        (nextProgress) => {
          setProgress(nextProgress);
          setMessage(`Indexing ${nextProgress.currentFilename ?? 'photos'}…`);
        },
        { downloadCloudAssets, enableOcr },
      );
      const count = await indexedPhotoCount();
      await enableBackgroundIndexing().catch(() => undefined);
      await backgroundDiagnostics().then(setBackgroundInfo).catch(() => undefined);
      setPhotoCount(count);
      setPhotoAccess(summary.access);
      setMessage(
        `Ready. Indexed ${summary.indexed}, removed ${summary.removed}, failed ${summary.failed}` +
          `${summary.cloudOnly ? `, ${summary.cloudOnly} in iCloud` : ''}` +
          `${summary.unavailable ? `, ${summary.unavailable} unavailable` : ''}` +
          `${summary.ocrIndexed ? `, read text in ${summary.ocrIndexed}` : ''}` +
          `${summary.ocrFailed ? `, OCR failed for ${summary.ocrFailed}` : ''}.`,
      );
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function managePhotoAccess(): Promise<void> {
    try {
      const nextAccess = await manageLimitedPhotoAccess();
      setPhotoAccess(nextAccess);
      setMessage('Photo selection updated. Refresh the index to apply it.');
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }

  async function benchmarkDevice(): Promise<void> {
    setBusy(true);
    setMessage('Benchmarking this device with a small photo sample…');
    try {
      const report = await runBenchmark();
      setBenchmark(report);
      setBackgroundInfo(report.background);
      setMessage('Benchmark complete. You can share the JSON report below.');
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function shareBenchmark(): Promise<void> {
    if (!benchmark) return;
    await Share.share({ message: JSON.stringify(benchmark, null, 2) });
  }

  async function testBackgroundIndex(): Promise<void> {
    setBusy(true);
    setMessage('Requesting a development background run…');
    try {
      const triggered = await triggerBackgroundIndexForTesting();
      setBackgroundInfo(await backgroundDiagnostics());
      setMessage(
        triggered
          ? 'Background test requested. Refresh diagnostics after it finishes.'
          : 'Background testing is available only in a development build.',
      );
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function refreshDiagnostics(): Promise<void> {
    try {
      setBackgroundInfo(await backgroundDiagnostics());
      setMessage('Device diagnostics refreshed.');
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }

  function confirmClearIndex(): void {
    Alert.alert(
      'Clear local search index?',
      'This removes embeddings, OCR text, and cached photo references from the app. Your original photos are not changed.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear index',
          style: 'destructive',
          onPress: () => void clearLocalIndex(),
        },
      ],
    );
  }

  async function clearLocalIndex(): Promise<void> {
    setBusy(true);
    try {
      await disableBackgroundIndexing();
      await clearPhotoIndex();
      setPhotoCount(0);
      setResults([]);
      setBenchmark(null);
      setSelectedResult(null);
      setBackgroundInfo(await backgroundDiagnostics().catch(() => null));
      setMessage(
        'Local search index cleared and background indexing paused. Your original photos were not changed.',
      );
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function search(): Promise<void> {
    if (!query.trim()) return;
    setBusy(true);
    setMessage(`Searching ${photoCount.toLocaleString()} photos…`);
    try {
      const nextResults = await searchLibrary(query);
      setResults(nextResults);
      setMessage(`${nextResults.length} best matches for “${query.trim()}”`);
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>PRIVATE · ON DEVICE</Text>
            <Text style={styles.title}>Photo Search</Text>
          </View>
          <View style={styles.countBadge}>
            <Text style={styles.count}>{photoCount.toLocaleString()}</Text>
            <Text style={styles.countLabel}>photos</Text>
          </View>
        </View>

        <View style={styles.searchRow}>
          <TextInput
            accessibilityLabel="Photo search"
            editable={!busy && photoCount > 0}
            onChangeText={setQuery}
            onSubmitEditing={() => void search()}
            placeholder="dog on a beach"
            placeholderTextColor="#707078"
            returnKeyType="search"
            style={styles.searchInput}
            value={query}
          />
          <Pressable
            accessibilityLabel="Search indexed photos"
            accessibilityRole="button"
            disabled={busy || !query.trim() || photoCount === 0}
            onPress={() => void search()}
            style={({ pressed }) => [styles.searchButton, pressed && styles.pressed]}
          >
            <Text style={styles.searchButtonText}>Search</Text>
          </Pressable>
        </View>

        <View style={styles.statusRow}>
          {busy ? <ActivityIndicator color="#9f8cff" /> : <View style={styles.statusDot} />}
          <Text numberOfLines={2} style={styles.statusText}>{message}</Text>
          <Pressable
            accessibilityLabel={photoCount ? 'Refresh photo index' : 'Index photos'}
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void refreshIndex()}
            style={({ pressed }) => [styles.indexButton, pressed && styles.pressed]}
          >
            <Text style={styles.indexButtonText}>{photoCount ? 'Refresh' : 'Index photos'}</Text>
          </Pressable>
        </View>

        {progress ? (
          <Text style={styles.progressText}>
            {progress.processed.toLocaleString()} processed · {progress.failed} failed
          </Text>
        ) : null}

        {photoAccess === 'limited' ? (
          <View style={styles.noticeRow}>
            <Text style={styles.noticeText}>Only selected photos are available.</Text>
            <Pressable accessibilityRole="button" onPress={() => void managePhotoAccess()}>
              <Text style={styles.noticeAction}>Manage</Text>
            </Pressable>
          </View>
        ) : null}

        {Platform.OS === 'ios' ? (
          <View style={styles.optionRow}>
            <View style={styles.optionCopy}>
              <Text style={styles.optionTitle}>Include iCloud originals</Text>
              <Text style={styles.optionDetail}>Downloads only during a foreground refresh.</Text>
            </View>
            <Switch
              accessibilityLabel="Include iCloud originals"
              disabled={busy}
              onValueChange={setDownloadCloudAssets}
              trackColor={{ false: '#353242', true: '#7463d8' }}
              value={downloadCloudAssets}
            />
          </View>
        ) : null}

        <View style={styles.optionRow}>
          <View style={styles.optionCopy}>
            <Text style={styles.optionTitle}>Read visible text</Text>
            <Text style={styles.optionDetail}>
              Improves screenshots and receipts, but makes indexing slower.
            </Text>
          </View>
          <Switch
            accessibilityLabel="Read visible text with on-device OCR"
            disabled={busy}
            onValueChange={(enabled) => {
              setEnableOcr(enabled);
              setMessage('OCR preference changed. Refresh the index to apply it.');
            }}
            trackColor={{ false: '#353242', true: '#7463d8' }}
            value={enableOcr}
          />
        </View>

        <View style={styles.diagnostics}>
          <View style={styles.diagnosticsHeader}>
            <View>
              <Text style={styles.diagnosticsTitle}>Device diagnostics</Text>
              <Text style={styles.diagnosticsDetail}>
                {backgroundInfo
                  ? backgroundInfo.enabled
                    ? `Background ${backgroundInfo.available ? 'available' : 'restricted'} · ${
                        backgroundInfo.registered ? 'registered' : 'not registered'
                      }`
                    : 'Background indexing paused until the next manual index'
                  : 'Checking background availability…'}
              </Text>
              {backgroundInfo ? (
                <Text style={styles.diagnosticsDetail}>
                  {backgroundHealthSummary(backgroundInfo)}
                </Text>
              ) : null}
            </View>
            <View style={styles.diagnosticsActions}>
              {__DEV__ ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => void testBackgroundIndex()}
                  style={({ pressed }) => [styles.indexButton, pressed && styles.pressed]}
                >
                  <Text style={styles.indexButtonText}>Test background</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => void refreshDiagnostics()}
                style={({ pressed }) => [styles.indexButton, pressed && styles.pressed]}
              >
                <Text style={styles.indexButtonText}>Refresh diagnostics</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => void benchmarkDevice()}
                style={({ pressed }) => [styles.indexButton, pressed && styles.pressed]}
              >
                <Text style={styles.indexButtonText}>Benchmark</Text>
              </Pressable>
            </View>
          </View>
          {benchmark ? (
            <View style={styles.benchmarkResult}>
              <Text style={styles.benchmarkText}>
                Image {formatMs(benchmark.timing.imageEmbedding.meanMs)} · Text{' '}
                {formatMs(benchmark.timing.textEmbedding.meanMs)} · Search{' '}
                {formatMs(benchmark.timing.vectorSearch.meanMs)}
                {benchmark.library.ocrEnabled
                  ? ` · OCR ${formatMs(benchmark.timing.ocr.meanMs)}`
                  : ''}
              </Text>
              <Pressable accessibilityRole="button" onPress={() => void shareBenchmark()}>
                <Text style={styles.noticeAction}>Share JSON</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.localDataActions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setPrivacyVisible(true)}
              style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}
            >
              <Text style={styles.noticeAction}>Privacy & data</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy || photoCount === 0}
              onPress={confirmClearIndex}
              style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}
            >
              <Text style={[styles.clearAction, (busy || photoCount === 0) && styles.disabledText]}>
                Clear local index
              </Text>
            </Pressable>
          </View>
        </View>

        <FlatList
          columnWrapperStyle={styles.gridRow}
          contentContainerStyle={styles.grid}
          data={results}
          keyExtractor={(item) => item.assetId}
          numColumns={3}
          renderItem={({ item }) => (
            <Pressable
              accessibilityLabel={`Open ${item.filename}, similarity ${item.score.toFixed(2)}`}
              accessibilityRole="imagebutton"
              onPress={() => setSelectedResult(item)}
              style={({ pressed }) => [styles.card, pressed && styles.pressed]}
            >
              <Image source={{ uri: item.uri }} style={styles.photo} />
              <View style={styles.scoreBadge}>
                <Text style={styles.score}>{item.score.toFixed(2)}</Text>
              </View>
            </Pressable>
          )}
        />
      </KeyboardAvoidingView>

      <Modal
        animationType="fade"
        onRequestClose={() => setSelectedResult(null)}
        transparent={false}
        visible={selectedResult !== null}
      >
        <SafeAreaView style={styles.previewSafeArea}>
          <View style={styles.modalHeader}>
            <View style={styles.modalHeaderCopy}>
              <Text numberOfLines={1} style={styles.modalTitle}>
                {selectedResult?.filename ?? 'Photo'}
              </Text>
              {selectedResult ? (
                <Text style={styles.modalDetail}>Similarity {selectedResult.score.toFixed(3)}</Text>
              ) : null}
            </View>
            <Pressable
              accessibilityLabel="Close photo preview"
              accessibilityRole="button"
              onPress={() => setSelectedResult(null)}
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
            >
              <Text style={styles.closeButtonText}>Close</Text>
            </Pressable>
          </View>
          {selectedResult ? (
            <Image
              accessibilityLabel={selectedResult.filename}
              resizeMode="contain"
              source={{ uri: selectedResult.uri }}
              style={styles.previewImage}
            />
          ) : null}
        </SafeAreaView>
      </Modal>

      <Modal
        animationType="slide"
        onRequestClose={() => setPrivacyVisible(false)}
        presentationStyle="pageSheet"
        visible={privacyVisible}
      >
        <SafeAreaView style={styles.privacySafeArea}>
          <View style={styles.modalHeader}>
            <View style={styles.modalHeaderCopy}>
              <Text style={styles.modalTitle}>Privacy & data</Text>
              <Text style={styles.modalDetail}>CLIP Photo Search 1.0</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setPrivacyVisible(false)}
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
            >
              <Text style={styles.closeButtonText}>Done</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.privacyContent}>
            <PrivacySection
              body="Photos, embeddings, OCR text, search queries, and the search index are processed and stored only on this device. The app has no account, advertising, analytics, or application server."
              title="Local by design"
            />
            <PrivacySection
              body="The app reads only the photos you allow. Limited photo access can be changed with Manage. On iOS, Include iCloud originals lets the system download originals during a foreground refresh."
              title="Photo access"
            />
            <PrivacySection
              body="Read visible text is optional. When enabled, OCR runs on the device with Apple Vision or Android ML Kit and its extracted text remains in the local index."
              title="Optional OCR"
            />
            <PrivacySection
              body="A benchmark report contains aggregate timing and device details, never photos, filenames, OCR text, queries, local photo addresses, or embeddings. Nothing leaves the app unless you explicitly open the share sheet and choose a destination."
              title="Sharing"
            />
            <PrivacySection
              body="Clear local index removes cached photo references, embeddings, and OCR text and pauses background indexing, without deleting or modifying any original photo. A later manual index enables background refresh again. Uninstalling the app also removes its private data."
              title="Your control"
            />
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

function PrivacySection({ body, title }: { body: string; title: string }) {
  return (
    <View style={styles.privacySection}>
      <Text style={styles.privacyTitle}>{title}</Text>
      <Text style={styles.privacyBody}>{body}</Text>
    </View>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function formatMs(value: number | null): string {
  return value === null ? 'n/a' : `${value.toFixed(1)} ms`;
}

function backgroundHealthSummary(info: BackgroundDiagnostics): string {
  const { health } = info;
  if (health.runsRecorded === 0) return 'No background runs recorded yet.';
  return (
    `${health.runsRecorded} runs · ${health.failedRuns} failed · ` +
    `${health.indexedPhotos} photos indexed · last ${relativeTime(health.lastRunAt)}`
  );
}

function relativeTime(value: string | null): string {
  if (!value) return 'unknown';
  const elapsedMs = Date.now() - Date.parse(value);
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return value;
  const minutes = Math.floor(elapsedMs / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#0b0b0f' },
  container: { flex: 1, paddingHorizontal: 18, paddingTop: 18 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eyebrow: { color: '#9f8cff', fontSize: 11, fontWeight: '700', letterSpacing: 1.6 },
  title: { color: '#f7f5ff', fontSize: 34, fontWeight: '700', letterSpacing: -1.2 },
  countBadge: {
    backgroundColor: '#18171f', borderColor: '#2a2835', borderRadius: 16, borderWidth: 1,
    minWidth: 76, paddingHorizontal: 14, paddingVertical: 9, alignItems: 'center',
  },
  count: { color: '#f7f5ff', fontSize: 18, fontWeight: '700' },
  countLabel: { color: '#8c8996', fontSize: 11 },
  searchRow: { flexDirection: 'row', gap: 10, marginTop: 24 },
  searchInput: {
    backgroundColor: '#18171f', borderColor: '#2a2835', borderRadius: 15, borderWidth: 1,
    color: '#f7f5ff', flex: 1, fontSize: 16, height: 52, paddingHorizontal: 16,
  },
  searchButton: {
    alignItems: 'center', backgroundColor: '#9f8cff', borderRadius: 15,
    justifyContent: 'center', paddingHorizontal: 18,
  },
  searchButtonText: { color: '#121018', fontWeight: '800' },
  statusRow: { alignItems: 'center', flexDirection: 'row', gap: 9, marginTop: 14 },
  statusDot: { backgroundColor: '#65d6a8', borderRadius: 4, height: 8, width: 8 },
  statusText: { color: '#aaa7b3', flex: 1, fontSize: 12, lineHeight: 17 },
  indexButton: {
    borderColor: '#353242', borderRadius: 10, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 7,
  },
  indexButtonText: { color: '#d7d2e6', fontSize: 12, fontWeight: '700' },
  progressText: { color: '#777482', fontSize: 11, marginTop: 7 },
  noticeRow: {
    alignItems: 'center', backgroundColor: '#221f19', borderColor: '#4b422d', borderRadius: 11,
    borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', marginTop: 12,
    paddingHorizontal: 12, paddingVertical: 9,
  },
  noticeText: { color: '#d8ccb0', fontSize: 12 },
  noticeAction: { color: '#aa9aff', fontSize: 12, fontWeight: '800' },
  optionRow: {
    alignItems: 'center', backgroundColor: '#15141b', borderRadius: 12, flexDirection: 'row',
    justifyContent: 'space-between', marginTop: 12, paddingHorizontal: 13, paddingVertical: 10,
  },
  optionCopy: { flex: 1, paddingRight: 12 },
  optionTitle: { color: '#ddd9e9', fontSize: 13, fontWeight: '700' },
  optionDetail: { color: '#777482', fontSize: 11, marginTop: 2 },
  diagnostics: {
    borderColor: '#2a2835', borderRadius: 13, borderWidth: 1, marginTop: 12,
    paddingHorizontal: 12, paddingVertical: 10,
  },
  diagnosticsHeader: { alignItems: 'flex-start' },
  diagnosticsActions: {
    alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', gap: 6,
    justifyContent: 'flex-end', marginTop: 8,
  },
  diagnosticsTitle: { color: '#ddd9e9', fontSize: 13, fontWeight: '700' },
  diagnosticsDetail: { color: '#777482', fontSize: 10, marginTop: 2 },
  benchmarkResult: {
    alignItems: 'center', borderTopColor: '#2a2835', borderTopWidth: 1, flexDirection: 'row',
    justifyContent: 'space-between', marginTop: 9, paddingTop: 9,
  },
  benchmarkText: { color: '#aaa7b3', flex: 1, fontSize: 10, paddingRight: 8 },
  localDataActions: {
    borderTopColor: '#2a2835', borderTopWidth: 1, flexDirection: 'row',
    justifyContent: 'space-between', marginTop: 9, paddingTop: 9,
  },
  textButton: { paddingVertical: 3 },
  clearAction: { color: '#ef9c9c', fontSize: 12, fontWeight: '800' },
  disabledText: { color: '#57535e' },
  grid: { paddingBottom: 28, paddingTop: 18 },
  gridRow: { gap: 6, marginBottom: 6 },
  card: { aspectRatio: 1, borderRadius: 12, flex: 1, maxWidth: '32.5%', overflow: 'hidden' },
  photo: { backgroundColor: '#18171f', height: '100%', width: '100%' },
  scoreBadge: {
    backgroundColor: 'rgba(10, 9, 14, 0.78)', borderRadius: 7, bottom: 6,
    paddingHorizontal: 6, paddingVertical: 3, position: 'absolute', right: 6,
  },
  score: { color: '#f7f5ff', fontSize: 10, fontWeight: '700' },
  previewSafeArea: { backgroundColor: '#08080b', flex: 1 },
  privacySafeArea: { backgroundColor: '#0b0b0f', flex: 1 },
  modalHeader: {
    alignItems: 'center', borderBottomColor: '#2a2835', borderBottomWidth: 1,
    flexDirection: 'row', gap: 12, justifyContent: 'space-between', padding: 18,
  },
  modalHeaderCopy: { flex: 1 },
  modalTitle: { color: '#f7f5ff', fontSize: 18, fontWeight: '700' },
  modalDetail: { color: '#8c8996', fontSize: 11, marginTop: 3 },
  closeButton: {
    borderColor: '#353242', borderRadius: 10, borderWidth: 1,
    paddingHorizontal: 13, paddingVertical: 8,
  },
  closeButtonText: { color: '#d7d2e6', fontSize: 12, fontWeight: '800' },
  previewImage: { flex: 1, width: '100%' },
  privacyContent: { gap: 14, padding: 20, paddingBottom: 40 },
  privacySection: {
    backgroundColor: '#15141b', borderColor: '#2a2835', borderRadius: 13,
    borderWidth: 1, padding: 15,
  },
  privacyTitle: { color: '#ddd9e9', fontSize: 15, fontWeight: '700' },
  privacyBody: { color: '#aaa7b3', fontSize: 13, lineHeight: 20, marginTop: 6 },
  pressed: { opacity: 0.72 },
});
