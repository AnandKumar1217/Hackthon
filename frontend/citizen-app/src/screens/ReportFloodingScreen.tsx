import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  CATEGORY_META,
  type FloodGuardStoreSnapshot,
  type IncidentCategory,
  type LanguageCode,
  type Report,
} from '@floodguard/shared';
import type { CitizenReportDraft } from '../../App';
import { citizenClient } from '../services/client';
import type { SeverityLevel } from '@floodguard/design-system';
import {
  CITIZEN_PALETTE,
  GlassCard,
  GradientButton,
  MenuListRow,
  SkyBackdrop,
} from '../components/CitizenUI';
import { WebLiveCameraModal } from '../components/WebLiveCameraModal';
import { useAndroidBackHandler } from '../utils/androidBack';
import { callEmergencyNumber } from '../utils/emergencyDial';
import { requestRealDeviceLocation, type ActiveCitizenLocation } from '../utils/deviceLocation';
import { hasNativeLiveCamera, launchNativeLiveCamera } from '../utils/liveCameraRuntime';

const clampMapCoord = (v: number) => Math.max(20, Math.min(980, v));

const WATER_LEVELS: Array<{
  key: SeverityLevel;
  title: string;
  sub: string;
  color: string;
  bg: string;
}> = [
  { key: 'low', title: 'Ankle', sub: 'Low', color: '#059669', bg: '#ECFDF5' },
  { key: 'medium', title: 'Knee', sub: 'Watch', color: '#D97706', bg: '#FFFBEB' },
  { key: 'critical', title: 'Waist', sub: 'Danger', color: '#DC2626', bg: '#FEF2F2' },
];

const ISSUE_CHIPS: Array<{
  id: IncidentCategory;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  bg: string;
}> = [
  { id: 'road_waterlogging', label: 'Road Flood', icon: 'water', color: '#0284C7', bg: '#E0F2FE' },
  { id: 'drain_overflow', label: 'Drain', icon: 'rainy', color: '#0D9488', bg: '#CCFBF1' },
  { id: 'underpass_submersion', label: 'Underpass', icon: 'car', color: '#4F46E5', bg: '#EEF2FF' },
  { id: 'basement_flooding', label: 'Basement', icon: 'home', color: '#B45309', bg: '#FEF3C7' },
  { id: 'lake_swd_breach', label: 'Lake Breach', icon: 'water-outline', color: '#0369A1', bg: '#E0F2FE' },
  { id: 'tree_fall_flooding', label: 'Road Hazard', icon: 'warning', color: '#EA580C', bg: '#FFEDD5' },
];

function formatDateTimeStamp(isoOrNow?: string): string {
  const dt = isoOrNow ? new Date(isoOrNow) : new Date();
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

async function compressLiveCameraFileForWeb(
  file: File,
  maxDim = 1280,
  targetKb = 250,
): Promise<{ dataUrl: string; originalKb: number; compressedKb: number }> {
  const originalKb = Math.max(1, Math.round(file.size / 1024));
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    const raw = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onerror = () => reject(new Error('File read error'));
      r.onload = () => resolve(String(r.result || ''));
      r.readAsDataURL(file);
    });
    return { dataUrl: raw, originalKb, compressedKb: originalKb };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new window.Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Invalid image file'));
      i.src = objectUrl;
    });
    const ratio = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const w = Math.max(160, Math.round(img.width * ratio));
    const h = Math.max(120, Math.round(img.height * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, w, h);

    let out = canvas.toDataURL('image/jpeg', 0.8);
    for (const q of [0.68, 0.56, 0.45]) {
      const kbNow = Math.round((out.length * 0.75) / 1024);
      if (kbNow <= targetKb) break;
      out = canvas.toDataURL('image/jpeg', q);
    }
    const compressedKb = Math.max(1, Math.round((out.length * 0.75) / 1024));
    return { dataUrl: out, originalKb, compressedKb };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function ReportFloodingScreen({
  store,
  activeLocation,
  draft,
  onChangeDraft,
  onSubmitted,
  onBackToMyReports,
}: {
  store: FloodGuardStoreSnapshot;
  language: LanguageCode;
  activeLocation?: ActiveCitizenLocation | null;
  draft: CitizenReportDraft;
  onChangeDraft: React.Dispatch<React.SetStateAction<CitizenReportDraft>>;
  onSubmitted: (report: Report) => void;
  onBackToMyReports?: () => void;
}) {
  const liveCameraInputRef = useRef<HTMLInputElement | null>(null);
  const idempotencyRef = useRef<string>(
    `fg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  const citizen =
    store.citizens.find((c) => c.id === store.currentCitizenId) ?? store.citizens[0];

  const [viewMode, setViewMode] = useState<'live_form' | 'offline_queue'>('live_form');
  const [webCameraOpen, setWebCameraOpen] = useState(false);
  const [refreshingGps, setRefreshingGps] = useState(false);
  const [liveClock, setLiveClock] = useState(() => formatDateTimeStamp());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [offlineNotice, setOfflineNotice] = useState('');
  const [queuedReports, setQueuedReports] = useState<Array<any>>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem('fg_citizen_offline_reports_v1');
        return raw ? JSON.parse(raw) : [];
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });

  const selectedWard = store.wards.find((w) => w.id === draft.wardId) ?? store.wards[0];
  const nativeCamReady = useMemo(() => hasNativeLiveCamera(), []);

  useAndroidBackHandler(() => {
    if (viewMode === 'offline_queue') {
      setViewMode('live_form');
      return true;
    }
    if (webCameraOpen) {
      setWebCameraOpen(false);
      return true;
    }
    return false;
  });

  // Live ticking date & time display
  useEffect(() => {
    const timer = setInterval(() => {
      setLiveClock(formatDateTimeStamp());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Automatically sync current GPS location when opening Report page
  const syncLiveLocation = async (silent = false) => {
    if (!silent) setError('');
    setRefreshingGps(true);
    try {
      const res = await requestRealDeviceLocation(store.wards);
      if (res.ok !== true) {
        if (!silent) setError(res.message);
        return;
      }
      const accuracy = res.accuracyMeters ?? 15;
      onChangeDraft((prev) => ({
        ...prev,
        wardId: res.matchedWard?.id ?? prev.wardId,
        pin: {
          mapX: res.matchedWard ? clampMapCoord(res.matchedWard.mapX) : prev.pin.mapX,
          mapY: res.matchedWard ? clampMapCoord(res.matchedWard.mapY) : prev.pin.mapY,
          lat: res.lat,
          lng: res.lng,
        },
        gpsAccuracyMeters: accuracy,
        addressLabel: res.areaLabel,
      }));
    } finally {
      setRefreshingGps(false);
    }
  };

  useEffect(() => {
    void syncLiveLocation(true);
  }, []);

  const persistQueue = (next: Array<any>) => {
    setQueuedReports(next);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('fg_citizen_offline_reports_v1', JSON.stringify(next));
      }
    } catch {
      // Ignore quota errors
    }
  };

  const retryQueuedReports = async (userReconfirmed = false) => {
    setSubmitting(true);
    setError('');
    const remaining: Array<any> = [];
    let syncedCount = 0;

    for (const item of queuedReports) {
      try {
        const queuedAgeMins = item.queuedAt
          ? Math.max(0, Math.round((Date.now() - Date.parse(item.queuedAt)) / 60000))
          : 0;
        if (queuedAgeMins >= 15 && !userReconfirmed && !item.userReconfirmed) {
          remaining.push({ ...item, needsReconfirmation: true });
          continue;
        }
        await citizenClient.submitCitizenReport({
          ...item,
          isDelayedOfflineSubmission: true,
          userReconfirmed: Boolean(userReconfirmed || item.userReconfirmed),
        });
        syncedCount += 1;
      } catch {
        remaining.push(item);
      }
    }

    persistQueue(remaining);
    setSubmitting(false);
    if (syncedCount > 0 && remaining.length === 0) {
      setOfflineNotice(`Synced ${syncedCount} queued report(s) to Authority.`);
      setViewMode('live_form');
    } else if (syncedCount > 0) {
      setOfflineNotice(`Synced ${syncedCount} report(s).`);
    } else if (remaining.length > 0) {
      setError(`Still unable to reach server — ${remaining.length} report(s) remain queued.`);
    }
  };

  const applyLivePhotoCapture = (dataUrl: string, compressedKb: number, originalKb = compressedKb) => {
    const nowIso = new Date().toISOString();
    const locLabel = draft.addressLabel || activeLocation?.label || selectedWard?.name || 'Bengaluru';
    onChangeDraft((prev) => ({
      ...prev,
      photoDataUrl: dataUrl,
      photoCaption: `Live Camera · ${locLabel} · ${formatDateTimeStamp(nowIso)}`,
      captureSource: 'live_camera',
      clientCapturedAt: nowIso,
      originalKb,
      compressedKb,
    }));
    setError('');
  };

  const handleOpenLiveCamera = async () => {
    setError('');
    if (Platform.OS === 'web') {
      setWebCameraOpen(true);
      return;
    }

    const res = await launchNativeLiveCamera();
    if (res.ok !== true) {
      if (!res.canceled) {
        setError(res.message);
      }
      return;
    }
    applyLivePhotoCapture(res.dataUrl, res.sizeKb, res.sizeKb);
  };

  const handleProcessWebCaptureInput = async (file: File) => {
    setError('');
    if (!file.type.startsWith('image/')) {
      setError('Please capture a live JPEG, PNG, or WebP camera image.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('Captured image exceeds 8 MB limit.');
      return;
    }
    try {
      const { dataUrl, originalKb, compressedKb } = await compressLiveCameraFileForWeb(file, 1280, 250);
      applyLivePhotoCapture(dataUrl, compressedKb, originalKb);
    } catch {
      setError('Could not process live camera photo.');
    }
  };

  const handleSendToAuthority = async () => {
    setError('');
    if (!draft.photoDataUrl || draft.captureSource !== 'live_camera') {
      setError('Please capture a live camera photo first before sending to Authority.');
      return;
    }

    const capturedIso = draft.clientCapturedAt || new Date().toISOString();
    const locLabel =
      draft.addressLabel.trim() || activeLocation?.label || selectedWard?.name || 'Bengaluru';
    const resolvedTitle = `${CATEGORY_META[draft.category].shortLabel} at ${locLabel}`.slice(0, 190);
    const resolvedDesc = (
      draft.description.trim() ||
      `Live flood photo captured on ${formatDateTimeStamp(capturedIso)} at ${locLabel} (${draft.pin.lat.toFixed(5)}, ${draft.pin.lng.toFixed(5)}).`
    ).slice(0, 1900);

    setSubmitting(true);
    try {
      const { reportId, incidentId } = await citizenClient.submitCitizenReport({
        citizenId: citizen?.id,
        citizenName: citizen?.name,
        category: draft.category,
        title: resolvedTitle,
        description: resolvedDesc,
        wardId: selectedWard?.id ?? draft.wardId,
        addressLabel: locLabel,
        lat: draft.pin.lat,
        lng: draft.pin.lng,
        mapX: clampMapCoord(draft.pin.mapX),
        mapY: clampMapCoord(draft.pin.mapY),
        photoDataUrl: draft.photoDataUrl,
        photoCaption: `Live Camera · ${locLabel} · ${formatDateTimeStamp(capturedIso)}`,
        estimatedSeverityHint: draft.severityHint,
        consentGiven: true,
        idempotencyKey: idempotencyRef.current,
        locationAccuracyMeters: draft.gpsAccuracyMeters ?? 20,
        captureSource: 'live_camera',
        clientCapturedAt: capturedIso,
        originalKb: draft.originalKb,
        compressedKb: draft.compressedKb,
      });

      const foundReport = citizenClient.getSnapshot().reports.find((r) => r.id === reportId);
      const confirmationReport: Report = foundReport ?? {
        id: reportId,
        citizenId: citizen?.id ?? 'guest',
        citizenName: citizen?.name ?? 'Citizen Reporter',
        incidentId,
        category: draft.category,
        title: resolvedTitle,
        description: resolvedDesc,
        wardId: selectedWard?.id ?? draft.wardId,
        wardName: selectedWard?.name ?? 'Bengaluru',
        addressLabel: locLabel,
        lat: draft.pin.lat,
        lng: draft.pin.lng,
        mapX: clampMapCoord(draft.pin.mapX),
        mapY: clampMapCoord(draft.pin.mapY),
        evidence: [],
        consentGiven: true,
        submittedAt: new Date().toISOString(),
        status: 'unverified',
      };

      idempotencyRef.current = `fg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      onChangeDraft((prev) => ({
        ...prev,
        description: '',
        photoDataUrl: undefined,
        photoCaption: 'No live photo yet',
        captureSource: 'no_media',
        clientCapturedAt: undefined,
        originalKb: undefined,
        compressedKb: undefined,
      }));
      onSubmitted(confirmationReport);
    } catch (err: any) {
      const queuedKey = idempotencyRef.current;
      const queuedPayload = {
        citizenId: citizen?.id,
        citizenName: citizen?.name,
        category: draft.category,
        title: resolvedTitle,
        description: resolvedDesc,
        wardId: selectedWard?.id ?? draft.wardId,
        addressLabel: locLabel,
        lat: draft.pin.lat,
        lng: draft.pin.lng,
        mapX: clampMapCoord(draft.pin.mapX),
        mapY: clampMapCoord(draft.pin.mapY),
        photoDataUrl: draft.photoDataUrl,
        photoCaption: `Live Camera · ${locLabel} · ${formatDateTimeStamp(capturedIso)}`,
        estimatedSeverityHint: draft.severityHint,
        captureSource: 'live_camera',
        clientCapturedAt: capturedIso,
        locationAccuracyMeters: draft.gpsAccuracyMeters ?? 20,
        originalKb: draft.originalKb,
        compressedKb: draft.compressedKb,
        consentGiven: true,
        idempotencyKey: queuedKey,
        localQueueId: `q-${Date.now()}`,
        syncState: 'SAVED_OFFLINE',
        isDelayedOfflineSubmission: true,
        userReconfirmed: false,
        queuedAt: new Date().toISOString(),
      };
      persistQueue([
        ...queuedReports.filter((q) => q.idempotencyKey !== queuedPayload.idempotencyKey),
        queuedPayload,
      ]);
      idempotencyRef.current = `fg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setOfflineNotice(
        'Offline — live photo & GPS saved on device. Tap Retry once internet returns.',
      );
      setError(err?.message || 'Unable to reach Authority server right now.');
      setViewMode('offline_queue');
    } finally {
      setSubmitting(false);
    }
  };

  if (viewMode === 'offline_queue') {
    const needsReconfirm = queuedReports.some((r) => r.needsReconfirmation);
    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.pageTitle}>Saved offline reports</Text>
          <Text style={styles.pageSub}>Will send to Authority when back online.</Text>

          {offlineNotice ? (
            <GlassCard style={{ backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }}>
              <Text style={{ fontSize: 12.5, color: '#92400E', fontWeight: '600' }}>
                {offlineNotice}
              </Text>
            </GlassCard>
          ) : null}

          <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
            {queuedReports.length === 0 ? (
              <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                <Text style={{ fontSize: 13.5, color: CITIZEN_PALETTE.textMuted }}>
                  No queued reports waiting.
                </Text>
              </View>
            ) : (
              queuedReports.map((item, idx) => (
                <MenuListRow
                  key={item.localQueueId || idx}
                  icon="camera-outline"
                  title={item.addressLabel || item.title || 'Live Flood Report'}
                  subtitle={formatDateTimeStamp(item.clientCapturedAt || item.queuedAt)}
                  isLast={idx === queuedReports.length - 1}
                  onPress={() => void retryQueuedReports(Boolean(item.needsReconfirmation))}
                />
              ))
            )}
          </GlassCard>

          {error ? (
            <View style={styles.errorBox} accessibilityRole="alert">
              <Ionicons name="alert-circle" size={16} color="#B91C1C" />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {queuedReports.length > 0 && (
            <GradientButton
              title={needsReconfirm ? 'Confirm & Send to Authority' : 'Retry Sending'}
              loading={submitting}
              onPress={() => void retryQueuedReports(needsReconfirm)}
            />
          )}

          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => {
              if (onBackToMyReports) onBackToMyReports();
              else setViewMode('live_form');
            }}
            style={styles.centerLink}
          >
            <Text style={styles.centerLinkText}>Back to Live Report</Text>
          </TouchableOpacity>
        </ScrollView>
      </SkyBackdrop>
    );
  }

  const displayLocation =
    draft.addressLabel || activeLocation?.label || selectedWard?.name || 'Bengaluru';
  const stampedTime = draft.clientCapturedAt
    ? formatDateTimeStamp(draft.clientCapturedAt)
    : liveClock;
  const hasLivePhoto = Boolean(draft.photoDataUrl && draft.captureSource === 'live_camera');

  return (
    <SkyBackdrop showWave={false}>
      {Platform.OS === 'web' && (
        <input
          ref={liveCameraInputRef as React.RefObject<HTMLInputElement>}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void handleProcessWebCaptureInput(file);
          }}
        />
      )}

      <WebLiveCameraModal
        visible={webCameraOpen}
        onClose={() => setWebCameraOpen(false)}
        onCaptureDataUrl={(url, kb) => {
          setWebCameraOpen(false);
          applyLivePhotoCapture(url, kb, kb);
        }}
        onFallbackToFileInput={() => liveCameraInputRef.current?.click()}
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Clean Header + Quick 112 */}
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.pageTitle}>Live Report</Text>
            <Text style={styles.pageSub}>
              Live photo · Auto GPS, date &amp; time sent to Authority
            </Text>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Call 112 Emergency"
            onPress={() => void callEmergencyNumber('112')}
            style={styles.sosBadge}
          >
            <Ionicons name="call" size={13} color="#DC2626" />
            <Text style={styles.sosBadgeText}>112</Text>
          </TouchableOpacity>
        </View>

        {/* Live Telemetry Stamp Card: Location + Date & Time */}
        <GlassCard style={styles.telemetryCard}>
          <View style={styles.telemetryRow}>
            <View style={[styles.telemetryIcon, { backgroundColor: '#EFF6FF' }]}>
              <Ionicons name="location" size={16} color="#0066E8" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.telemetryLabel}>CURRENT LOCATION</Text>
              <Text style={styles.telemetryValue} numberOfLines={1}>
                {displayLocation}
              </Text>
              <Text style={styles.telemetryMeta}>
                {draft.pin.lat.toFixed(5)}, {draft.pin.lng.toFixed(5)} · GPS ±
                {Math.round(draft.gpsAccuracyMeters ?? 20)}m
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Refresh live GPS location"
              onPress={() => void syncLiveLocation(false)}
              style={styles.refreshChip}
            >
              <Ionicons name="refresh" size={14} color="#0066E8" />
              <Text style={styles.refreshChipText}>{refreshingGps ? '...' : 'Sync'}</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.telemetryDivider} />

          <View style={styles.telemetryRow}>
            <View style={[styles.telemetryIcon, { backgroundColor: '#ECFDF5' }]}>
              <Ionicons name="time" size={16} color="#059669" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.telemetryLabel}>
                {hasLivePhoto ? 'CAPTURED DATE & TIME' : 'CURRENT DATE & TIME'}
              </Text>
              <Text style={styles.telemetryValue}>{stampedTime}</Text>
            </View>
            <View style={styles.liveClockPill}>
              <View style={styles.liveClockDot} />
              <Text style={styles.liveClockText}>{hasLivePhoto ? 'LOCKED' : 'LIVE'}</Text>
            </View>
          </View>
        </GlassCard>

        {/* Live Camera Capture Card — ONLY Live Camera (No Gallery, No Fake Demo) */}
        {hasLivePhoto ? (
          <GlassCard style={styles.previewCard}>
            <View style={styles.previewWrap}>
              <Image
                source={{ uri: draft.photoDataUrl }}
                style={styles.previewImg}
                resizeMode="cover"
              />
              <View style={styles.liveWatermarkTop}>
                <View style={styles.liveDotWhite} />
                <Text style={styles.liveWatermarkTopText}>LIVE CAMERA</Text>
              </View>
              <View style={styles.liveWatermarkBottom}>
                <Text style={styles.liveWatermarkBottomText} numberOfLines={2}>
                  {displayLocation} · {stampedTime}
                </Text>
              </View>
            </View>

            <View style={styles.previewActionsRow}>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => void handleOpenLiveCamera()}
                style={styles.retakeBtn}
              >
                <Ionicons name="camera" size={15} color="#0066E8" />
                <Text style={styles.retakeBtnText}>Retake Live Photo</Text>
              </TouchableOpacity>

              <TouchableOpacity
                accessibilityRole="button"
                onPress={() =>
                  onChangeDraft((prev) => ({
                    ...prev,
                    photoDataUrl: undefined,
                    captureSource: 'no_media',
                    clientCapturedAt: undefined,
                  }))
                }
                style={styles.clearPhotoBtn}
              >
                <Ionicons name="trash-outline" size={15} color="#DC2626" />
                <Text style={styles.clearPhotoText}>Clear</Text>
              </TouchableOpacity>
            </View>
          </GlassCard>
        ) : (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Open live camera to capture flood photo"
            activeOpacity={0.86}
            onPress={() => void handleOpenLiveCamera()}
            style={styles.cameraHeroBox}
          >
            <View style={styles.cameraCircleBtn}>
              <Ionicons name="camera" size={30} color="#FFFFFF" />
            </View>
            <Text style={styles.cameraHeroTitle}>Tap to Take Live Photo</Text>
            <Text style={styles.cameraHeroSub}>
              Live camera only · Location, date &amp; time attach automatically
            </Text>
            {Platform.OS !== 'web' && !nativeCamReady ? (
              <View style={styles.nativeWarnPill}>
                <Ionicons name="information-circle" size={14} color="#B45309" />
                <Text style={styles.nativeWarnText}>
                  Requires rebuilt Dev Client APK with expo-image-picker
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>
        )}

        {/* Simple 1-Tap Water Depth & Issue Selector */}
        <GlassCard style={{ gap: 10 }}>
          <Text style={styles.sectionLabel}>Water level</Text>
          <View style={styles.levelsRow}>
            {WATER_LEVELS.map((lvl) => {
              const active =
                draft.severityHint === lvl.key ||
                (lvl.key === 'critical' && draft.severityHint === 'high');
              return (
                <TouchableOpacity
                  key={lvl.key}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  onPress={() => onChangeDraft((prev) => ({ ...prev, severityHint: lvl.key }))}
                  style={[
                    styles.levelPill,
                    active && { borderColor: lvl.color, backgroundColor: lvl.bg },
                  ]}
                  activeOpacity={0.84}
                >
                  <Text style={[styles.levelTitle, active && { color: lvl.color }]}>
                    {lvl.title}
                  </Text>
                  <Text style={[styles.levelSub, active && { color: lvl.color }]}>
                    {lvl.sub}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.sectionLabel, { marginTop: 2 }]}>What is happening?</Text>
          <View style={styles.issueWrap}>
            {ISSUE_CHIPS.map((opt) => {
              const active = draft.category === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  onPress={() => onChangeDraft((prev) => ({ ...prev, category: opt.id }))}
                  style={[styles.issueChip, active && styles.issueChipActive]}
                  activeOpacity={0.82}
                >
                  <Ionicons name={opt.icon} size={14} color={active ? '#FFFFFF' : opt.color} />
                  <Text style={[styles.issueChipText, active && { color: '#FFFFFF' }]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TextInput
            accessibilityLabel="Optional note"
            style={styles.noteInput}
            value={draft.description}
            onChangeText={(v) => onChangeDraft((prev) => ({ ...prev, description: v }))}
            placeholder="Optional note (e.g. Near bus stop or junction)"
            placeholderTextColor="#7A90AC"
          />
        </GlassCard>

        {queuedReports.length > 0 && (
          <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
            <MenuListRow
              icon="cloud-offline-outline"
              title="Offline queued reports"
              subtitle={`${queuedReports.length} waiting to sync`}
              isLast
              onPress={() => setViewMode('offline_queue')}
            />
          </GlassCard>
        )}

        {error ? (
          <View style={styles.errorBox} accessibilityRole="alert">
            <Ionicons name="alert-circle" size={16} color="#B91C1C" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <GradientButton
          title="Send to Authority for Verification"
          loading={submitting}
          disabled={!hasLivePhoto}
          onPress={() => void handleSendToAuthority()}
        />

        <View style={styles.verifyFooterNote}>
          <Ionicons name="shield-checkmark-outline" size={15} color="#0066E8" />
          <Text style={styles.verifyFooterText}>
            Sent directly to Authority Dashboard. Once verified, status updates live across the app.
          </Text>
        </View>
      </ScrollView>
    </SkyBackdrop>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: 16,
    gap: 12,
    paddingBottom: 28,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  pageTitle: {
    fontSize: 27,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
    letterSpacing: -0.4,
  },
  pageSub: {
    fontSize: 12.5,
    color: CITIZEN_PALETTE.textMuted,
    fontWeight: '500',
    marginTop: 2,
  },
  sosBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  sosBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#DC2626',
  },
  telemetryCard: {
    padding: 12,
    gap: 9,
  },
  telemetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  telemetryIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  telemetryLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.4,
  },
  telemetryValue: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 1,
  },
  telemetryMeta: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  telemetryDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
  },
  refreshChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  refreshChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0066E8',
  },
  liveClockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  liveClockDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#059669',
  },
  liveClockText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#047857',
  },
  cameraHeroBox: {
    borderRadius: 20,
    backgroundColor: '#EFF6FF',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#60A5FA',
    paddingVertical: 24,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  cameraCircleBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#0066E8',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0066E8',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 6,
  },
  cameraHeroTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: 2,
  },
  cameraHeroSub: {
    fontSize: 12,
    color: '#475569',
    textAlign: 'center',
  },
  nativeWarnPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 4,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  nativeWarnText: {
    fontSize: 11,
    color: '#92400E',
    fontWeight: '600',
  },
  previewCard: {
    padding: 10,
    gap: 10,
  },
  previewWrap: {
    position: 'relative',
    borderRadius: 14,
    overflow: 'hidden',
  },
  previewImg: {
    width: '100%',
    height: 215,
    borderRadius: 14,
  },
  liveWatermarkTop: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(5, 150, 105, 0.90)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  liveDotWhite: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  liveWatermarkTopText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  liveWatermarkBottom: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  liveWatermarkBottomText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  previewActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  retakeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 12,
    paddingVertical: 9,
  },
  retakeBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0066E8',
  },
  clearPhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  clearPhotoText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#DC2626',
  },
  sectionLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#36557D',
  },
  levelsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  levelPill: {
    flex: 1,
    borderRadius: 13,
    borderWidth: 1.2,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    paddingVertical: 9,
    alignItems: 'center',
    gap: 2,
  },
  levelTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  levelSub: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  issueWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  issueChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  issueChipActive: {
    backgroundColor: '#0066E8',
    borderColor: '#0066E8',
  },
  issueChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E293B',
  },
  noteInput: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DCE8F7',
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: CITIZEN_PALETTE.navy,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: 11,
  },
  errorText: {
    fontSize: 12.5,
    color: '#B91C1C',
    fontWeight: '600',
    flex: 1,
  },
  verifyFooterNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  verifyFooterText: {
    flex: 1,
    fontSize: 11.5,
    color: '#1E3A8A',
    fontWeight: '600',
  },
  centerLink: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  centerLinkText: {
    color: '#0066E8',
    fontSize: 13.5,
    fontWeight: '700',
  },
});
