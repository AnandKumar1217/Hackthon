import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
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
  type LanguageCode,
  type Report,
} from '@floodguard/shared';
import { citizenClient } from '../services/client';
import { useAndroidBackHandler } from '../utils/androidBack';
import type { IncidentStatus } from '@floodguard/design-system';
import {
  CITIZEN_PALETTE,
  GlassCard,
  GradientButton,
  MenuListRow,
  SeverityPill,
  SkyBackdrop,
  StepProgressBar,
} from '../components/CitizenUI';

const STATUS_PRETTY: Record<IncidentStatus, string> = {
  unverified: 'Submitted · Pending review',
  acknowledged: 'Under review',
  verified: 'Verified',
  assigned: 'Team assigned',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
  rejected: 'Not confirmed',
};

/* ============================================================================
 * C22 — Simple "Just Sent" Confirmation
 * ========================================================================== */
export function ReportConfirmationScreen({
  report,
  onTrackReport,
  onBackHome,
}: {
  report: Report;
  onTrackReport: (reportId: string) => void;
  onBackHome: () => void;
}) {
  const scaleAnim = useRef(new Animated.Value(0.6)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const ringScale = useRef(new Animated.Value(0.9)).current;
  const ringOpacity = useRef(new Animated.Value(0.6)).current;

  useEffect(() => {
    let cancelled = false;
    let pulseLoop: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (cancelled) return;
        if (reduced) {
          scaleAnim.setValue(1);
          fadeAnim.setValue(1);
          ringOpacity.setValue(0);
          return;
        }
        Animated.parallel([
          Animated.spring(scaleAnim, {
            toValue: 1,
            friction: 6,
            tension: 75,
            useNativeDriver: true,
          }),
          Animated.timing(fadeAnim, {
            toValue: 1,
            duration: 280,
            useNativeDriver: true,
          }),
        ]).start();

        pulseLoop = Animated.loop(
          Animated.parallel([
            Animated.timing(ringScale, {
              toValue: 1.45,
              duration: 1600,
              easing: Easing.out(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(ringOpacity, {
              toValue: 0,
              duration: 1600,
              easing: Easing.out(Easing.ease),
              useNativeDriver: true,
            }),
          ]),
        );
        pulseLoop.start();
      })
      .catch(() => {
        scaleAnim.setValue(1);
        fadeAnim.setValue(1);
      });

    return () => {
      cancelled = true;
      pulseLoop?.stop();
    };
  }, [fadeAnim, ringOpacity, ringScale, scaleAnim]);

  const timeStr = new Date(report.submittedAt).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <SkyBackdrop showWave>
      <ScrollView contentContainerStyle={sentStyles.container}>
        <Animated.View style={[sentStyles.heroWrap, { opacity: fadeAnim }]}>
          <View style={sentStyles.badgeArea}>
            <Animated.View
              style={[
                sentStyles.pulseRing,
                { transform: [{ scale: ringScale }], opacity: ringOpacity },
              ]}
            />
            <Animated.View style={[sentStyles.checkCircle, { transform: [{ scale: scaleAnim }] }]}>
              <Ionicons name="checkmark" size={40} color="#FFFFFF" />
            </Animated.View>
          </View>

          <Text style={sentStyles.title}>Sent!</Text>
          <Text style={sentStyles.subtitle}>
            Your live photo, GPS location &amp; time were sent to Authority for verification.
          </Text>
        </Animated.View>

        <GlassCard style={sentStyles.summaryCard}>
          <View style={sentStyles.summaryRow}>
            <View style={sentStyles.summaryIcon}>
              <Ionicons name="document-text-outline" size={16} color="#0066E8" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={sentStyles.summaryLabel}>Reference</Text>
              <Text style={sentStyles.summaryValue}>{report.referenceCode || report.id}</Text>
            </View>
            <View style={sentStyles.liveBadge}>
              <View style={sentStyles.liveDot} />
              <Text style={sentStyles.liveBadgeText}>LIVE</Text>
            </View>
          </View>

          <View style={sentStyles.divider} />

          <View style={sentStyles.summaryRow}>
            <View style={sentStyles.summaryIcon}>
              <Ionicons name="location-outline" size={16} color="#0066E8" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={sentStyles.summaryLabel}>{timeStr}</Text>
              <Text style={sentStyles.summaryValue} numberOfLines={1}>
                {report.addressLabel || report.wardName}
              </Text>
            </View>
          </View>
        </GlassCard>

        <View style={sentStyles.actions}>
          <GradientButton title="Track My Report" onPress={() => onTrackReport(report.id)} />
          <TouchableOpacity
            accessibilityRole="button"
            onPress={onBackHome}
            style={sentStyles.doneBtn}
            activeOpacity={0.8}
          >
            <Text style={sentStyles.doneBtnText}>Back to Home</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SkyBackdrop>
  );
}

/* ============================================================================
 * Animated 4-Step Live Tracker Row for My Reports
 * ========================================================================== */
const TRACKING_STEPS = ['Reported', 'Verified', 'Assigned', 'Resolved'] as const;

function AnimatedReportTrackCard({
  report,
  onPress,
}: {
  report: Report;
  onPress: () => void;
}) {
  const isRejected = report.status === 'rejected';
  const stageIndex = isRejected
    ? 1
    : report.status === 'resolved' || report.status === 'closed'
      ? 4
      : report.status === 'in_progress' || report.status === 'assigned'
        ? 3
        : report.status === 'verified'
          ? 2
          : 1;

  const targetProgress = isRejected ? 1 : stageIndex / 4;
  const progressAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let cancelled = false;
    let pulseLoop: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (cancelled) return;
        if (reduced) {
          progressAnim.setValue(targetProgress);
          pulseAnim.setValue(1);
          return;
        }
        Animated.timing(progressAnim, {
          toValue: targetProgress,
          duration: 550,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }).start();

        if (!isRejected && stageIndex < 4) {
          pulseLoop = Animated.loop(
            Animated.sequence([
              Animated.timing(pulseAnim, {
                toValue: 1.35,
                duration: 750,
                easing: Easing.inOut(Easing.ease),
                useNativeDriver: true,
              }),
              Animated.timing(pulseAnim, {
                toValue: 1,
                duration: 750,
                easing: Easing.inOut(Easing.ease),
                useNativeDriver: true,
              }),
            ]),
          );
          pulseLoop.start();
        }
      })
      .catch(() => {
        progressAnim.setValue(targetProgress);
      });

    return () => {
      cancelled = true;
      pulseLoop?.stop();
    };
  }, [isRejected, progressAnim, pulseAnim, stageIndex, targetProgress]);

  const accentColor = isRejected
    ? '#DC2626'
    : stageIndex === 4
      ? '#059669'
      : '#0066E8';
  const badgeBg = isRejected
    ? '#FEF2F2'
    : stageIndex === 4
      ? '#ECFDF5'
      : stageIndex >= 2
        ? '#EFF6FF'
        : '#FFFBEB';
  const badgeColor = isRejected
    ? '#DC2626'
    : stageIndex === 4
      ? '#059669'
      : stageIndex >= 2
        ? '#0066E8'
        : '#B45309';

  const timeLabel = new Date(report.submittedAt).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  const barWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      activeOpacity={0.84}
    >
      <GlassCard style={trackCardStyles.card}>
        <View style={trackCardStyles.topRow}>
          <View style={trackCardStyles.placeWrap}>
            <Text style={trackCardStyles.placeTitle} numberOfLines={1}>
              {report.wardName.split('/')[0].trim() || report.addressLabel}
            </Text>
            <Text style={trackCardStyles.metaText} numberOfLines={1}>
              {timeLabel} · {report.referenceCode || report.id}
            </Text>
          </View>
          <View style={[trackCardStyles.statusPill, { backgroundColor: badgeBg }]}>
            <Text style={[trackCardStyles.statusText, { color: badgeColor }]}>
              {STATUS_PRETTY[report.status] ?? report.status}
            </Text>
          </View>
        </View>

        {/* Animated Progress Track */}
        <View style={trackCardStyles.trackContainer}>
          <View style={trackCardStyles.trackBg}>
            <Animated.View
              style={[
                trackCardStyles.trackFill,
                { width: barWidth, backgroundColor: accentColor },
              ]}
            />
          </View>
          <View style={trackCardStyles.stepsRow}>
            {TRACKING_STEPS.map((lbl, idx) => {
              const stepNum = idx + 1;
              const completed = !isRejected && stepNum <= stageIndex;
              const isCurrent = !isRejected && stepNum === stageIndex && stageIndex < 4;
              return (
                <View key={lbl} style={trackCardStyles.stepItem}>
                  <Animated.View
                    style={[
                      trackCardStyles.stepDot,
                      {
                        backgroundColor: completed ? accentColor : '#E2E8F0',
                        borderColor: isCurrent ? '#BFDBFE' : 'transparent',
                        borderWidth: isCurrent ? 3 : 0,
                        transform: isCurrent ? [{ scale: pulseAnim }] : [{ scale: 1 }],
                      },
                    ]}
                  >
                    {completed && (
                      <Ionicons
                        name={stepNum < stageIndex || stageIndex === 4 ? 'checkmark' : 'ellipse'}
                        size={8}
                        color="#FFFFFF"
                      />
                    )}
                  </Animated.View>
                  <Text
                    style={[
                      trackCardStyles.stepLabel,
                      {
                        color: completed ? '#0F172A' : '#94A3B8',
                        fontWeight: completed ? '700' : '500',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {lbl}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>

        <View style={trackCardStyles.footerRow}>
          <Text style={trackCardStyles.addressText} numberOfLines={1}>
            {report.addressLabel || report.title}
          </Text>
          <View style={trackCardStyles.detailCue}>
            <Text style={trackCardStyles.detailCueText}>Details</Text>
            <Ionicons name="chevron-forward" size={14} color="#0066E8" />
          </View>
        </View>
      </GlassCard>
    </TouchableOpacity>
  );
}

/* ============================================================================
 * C23 — My Reports (Simple, Pretty & Animated Tracking)
 * ========================================================================== */
export function MyReportsScreen({
  store,
  onSelectReport,
  onOpenReportFlow,
}: {
  store: FloodGuardStoreSnapshot;
  language: LanguageCode;
  onSelectReport: (reportId: string) => void;
  onOpenReportFlow?: () => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<IncidentStatus | 'all'>('all');
  const citizen =
    store.citizens.find((c) => c.id === store.currentCitizenId) ?? store.citizens[0];

  const citizenReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return store.reports
      .filter((rep) => (!citizen || citizenClient.mode === 'api' ? true : rep.citizenId === citizen.id))
      .filter((rep) => {
        if (statusFilter !== 'all' && rep.status !== statusFilter) return false;
        if (!q) return true;
        return (
          rep.id.toLowerCase().includes(q) ||
          (rep.referenceCode ?? '').toLowerCase().includes(q) ||
          rep.title.toLowerCase().includes(q) ||
          rep.wardName.toLowerCase().includes(q) ||
          rep.addressLabel.toLowerCase().includes(q)
        );
      });
  }, [store.reports, citizen?.id, search, statusFilter]);

  const filters: Array<{ key: IncidentStatus | 'all'; label: string }> = [
    { key: 'all', label: 'All' },
    { key: 'unverified', label: 'Pending' },
    { key: 'verified', label: 'Verified' },
    { key: 'assigned', label: 'Assigned' },
    { key: 'resolved', label: 'Resolved' },
  ];

  return (
    <SkyBackdrop showWave={false}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={trackCardStyles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.pageTitle}>My Reports</Text>
            <Text style={styles.pageSub}>Live verification &amp; response tracking</Text>
          </View>
          {onOpenReportFlow && (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={onOpenReportFlow}
              style={trackCardStyles.newReportBtn}
              activeOpacity={0.85}
            >
              <Ionicons name="camera" size={15} color="#FFFFFF" />
              <Text style={trackCardStyles.newReportBtnText}>New</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.searchPill}>
          <Ionicons name="search-outline" size={16} color={CITIZEN_PALETTE.textMuted} />
          <TextInput
            accessibilityLabel="Search reports"
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Search area or reference..."
            placeholderTextColor="#7A90AC"
          />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
          {filters.map((f) => {
            const active = statusFilter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                onPress={() => setStatusFilter(f.key)}
                style={[styles.filterChip, active && styles.filterChipActive]}
              >
                <Text style={[styles.filterChipText, active && { color: '#FFFFFF' }]}>
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {citizenReports.length === 0 ? (
          <GlassCard style={{ paddingVertical: 28, alignItems: 'center', gap: 8 }}>
            <Ionicons name="document-text-outline" size={28} color="#94A3B8" />
            <Text style={{ fontSize: 15, fontWeight: '700', color: CITIZEN_PALETTE.navy }}>
              No reports yet
            </Text>
            <Text style={{ fontSize: 12.5, color: CITIZEN_PALETTE.textMuted, textAlign: 'center' }}>
              Tap New above to capture a live flood photo with GPS &amp; time.
            </Text>
          </GlassCard>
        ) : (
          <View style={{ gap: 12 }}>
            {citizenReports.slice(0, 12).map((rep) => (
              <AnimatedReportTrackCard
                key={rep.id}
                report={rep}
                onPress={() => onSelectReport(rep.id)}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </SkyBackdrop>
  );
}

/* ============================================================================
 * C24 — My Report Details & C25 — Add More Information
 * ========================================================================== */
export function ReportDetailsScreen({
  store,
  reportId,
  onBack,
  onOpenOnMap,
}: {
  store: FloodGuardStoreSnapshot;
  reportId: string;
  onBack: () => void;
  onOpenOnMap?: (incidentId: string) => void;
}) {
  const report = store.reports.find((r) => r.id === reportId);
  const [aiStatus, setAiStatus] = useState<any>(null);
  const [signedMediaUrls, setSignedMediaUrls] = useState<Record<string, string>>({});
  const [showAddInfo, setShowAddInfo] = useState(false);
  const [landmarkInput, setLandmarkInput] = useState('');
  const [detailsInput, setDetailsInput] = useState('');
  const [extraPhotoLabel, setExtraPhotoLabel] = useState('');
  const [infoSentNotice, setInfoSentNotice] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  useAndroidBackHandler(() => {
    if (showAddInfo) {
      setShowAddInfo(false);
      return true;
    }
    return false;
  });

  useEffect(() => {
    let active = true;
    if (!report) return;
    void citizenClient
      .getReportIntelligenceStatus(report.id)
      .then((res) => {
        if (active) setAiStatus(res);
      })
      .catch(() => {});
    report.evidence.forEach((ev) => {
      if (ev.url && ev.url.includes('/api/v1/media/') && !ev.url.includes('sig=')) {
        const mediaId = ev.url.split('/api/v1/media/')[1]?.split('?')[0];
        if (mediaId) {
          void citizenClient.getSignedMediaUrl(mediaId).then((signed) => {
            if (active && signed) setSignedMediaUrls((prev) => ({ ...prev, [ev.id]: signed }));
          }).catch(() => {});
        }
      }
    });
    return () => {
      active = false;
    };
  }, [report?.id, report?.status]);

  if (!report) {
    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.pageTitle}>Report not found</Text>
          <GradientButton title="Back to My Reports" onPress={onBack} />
        </ScrollView>
      </SkyBackdrop>
    );
  }

  const incident = store.incidents.find((i) => i.id === report.incidentId);
  const submittedTime = new Date(report.submittedAt).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  const updatedTime = incident
    ? new Date(incident.updatedAt || report.submittedAt).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : submittedTime;

  /* -------------------- C25: Add More Information -------------------- */
  if (showAddInfo) {
    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.pageTitle}>Add more information</Text>
          <Text style={styles.pageSub}>The reviewer requested a clearer location.</Text>

          {Platform.OS === 'web' && (
            <input
              ref={fileRef as React.RefObject<HTMLInputElement>}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) setExtraPhotoLabel(`${file.name} attached`);
              }}
            />
          )}

          <GlassCard style={{ gap: 14 }}>
            <View>
              <Text style={styles.inputLabel}>Nearest landmark</Text>
              <TextInput
                accessibilityLabel="Nearest landmark"
                style={styles.pillInput}
                value={landmarkInput}
                onChangeText={setLandmarkInput}
                placeholder="Enter a nearby landmark"
                placeholderTextColor="#7A90AC"
              />
            </View>
            <View>
              <Text style={styles.inputLabel}>Additional details</Text>
              <TextInput
                accessibilityLabel="Additional details"
                style={styles.pillInput}
                value={detailsInput}
                onChangeText={setDetailsInput}
                placeholder="Add a clarification"
                placeholderTextColor="#7A90AC"
              />
            </View>
            <View>
              <Text style={styles.inputLabel}>Evidence</Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  if (Platform.OS === 'web' && fileRef.current) fileRef.current.click();
                  else setExtraPhotoLabel('Clarification photo prepared');
                }}
                style={styles.pillInputBtn}
              >
                <Text style={{ fontSize: 14, color: extraPhotoLabel ? CITIZEN_PALETTE.navy : '#7A90AC' }}>
                  {extraPhotoLabel || 'Attach optional photo'}
                </Text>
              </TouchableOpacity>
            </View>
          </GlassCard>

          <GradientButton
            title="Send Update"
            onPress={() => {
              setInfoSentNotice(
                `Clarification noted for ${report.referenceCode || report.id}${landmarkInput ? ` (${landmarkInput})` : ''}.`,
              );
              setShowAddInfo(false);
            }}
          />

          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => setShowAddInfo(false)}
            style={styles.centerLink}
          >
            <Text style={styles.centerLinkText}>Back to Report</Text>
          </TouchableOpacity>
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C24: My Report Details -------------------- */
  const timelineSteps = [
    {
      title: STATUS_PRETTY[report.status] ?? 'Under review',
      subtitle: updatedTime,
      done: true,
    },
    {
      title: 'Report received',
      subtitle: submittedTime,
      done: true,
    },
    {
      title: 'Location',
      subtitle: report.addressLabel || report.wardName,
      done: true,
    },
    {
      title: 'Evidence',
      subtitle:
        report.evidence.length > 0
          ? `${report.evidence.length} photo attached`
          : `${CATEGORY_META[report.category].shortLabel} · Text & GPS`,
      done: true,
    },
  ];

  return (
    <SkyBackdrop showWave={false}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.pageTitle}>My report details</Text>
        <Text style={styles.pageSub}>
          {report.referenceCode || report.id} · {report.wardName.split('/')[0].trim()}
        </Text>

        {infoSentNotice ? (
          <GlassCard style={{ backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }}>
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#047857' }}>
              {infoSentNotice}
            </Text>
          </GlassCard>
        ) : null}

        {/* Vertical Check-Square Timeline */}
        <GlassCard style={{ paddingVertical: 8, paddingHorizontal: 14 }}>
          {timelineSteps.map((row, idx) => {
            const isLast = idx === timelineSteps.length - 1;
            return (
              <View key={row.title} style={[styles.vTimelineRow, !isLast && styles.vTimelineDivider]}>
                <View style={styles.vTimelineRail}>
                  <View style={styles.vCheckSquare}>
                    <Ionicons name="checkmark" size={16} color="#1D6FE8" />
                  </View>
                  {!isLast && <View style={styles.vLineConnector} />}
                </View>
                <View style={{ flex: 1, paddingVertical: 2 }}>
                  <Text style={styles.vRowTitle}>{row.title}</Text>
                  <Text style={styles.vRowSub}>{row.subtitle}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#1D6FE8" />
              </View>
            );
          })}
        </GlassCard>

        {report.evidence.length > 0 && (
          <GlassCard style={{ gap: 8 }}>
            <Text style={styles.secHeading}>Submitted Photo Evidence</Text>
            {report.evidence.map((ev) => {
              const displayUrl = signedMediaUrls[ev.id] || ev.url;
              return displayUrl ? (
                <Image
                  key={ev.id}
                  source={{ uri: displayUrl }}
                  style={styles.evidenceImg}
                  resizeMode="cover"
                />
              ) : null;
            })}
          </GlassCard>
        )}

        <GlassCard style={{ backgroundColor: '#EFF6FF', borderColor: '#C5DDF7', gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 11, fontWeight: '800', color: '#0369A1' }}>
              AI PROCESSING STATUS (ADVISORY ONLY)
            </Text>
            {incident && <SeverityPill severity={incident.aiAssessment.severityRecommendation} />}
          </View>
          <Text style={{ fontSize: 12, color: '#36557D' }}>
            {aiStatus?.processing_status
              ? `Pipeline: ${String(aiStatus.processing_status).toUpperCase()}`
              : 'Advisory review only — not official authority verification or safe-route certification.'}
          </Text>
        </GlassCard>

        <GradientButton
          title="View on Map"
          onPress={() => {
            if (onOpenOnMap) onOpenOnMap(report.incidentId);
            else onBack();
          }}
        />

        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 18 }}>
          <TouchableOpacity onPress={() => setShowAddInfo(true)} style={styles.centerLink}>
            <Text style={styles.centerLinkText}>Add more information</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onBack} style={styles.centerLink}>
            <Text style={styles.centerLinkText}>Back to My Reports</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SkyBackdrop>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: 16,
    gap: 14,
    paddingBottom: 34,
  },
  pageTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
    letterSpacing: -0.4,
  },
  pageSub: {
    fontSize: 14,
    color: CITIZEN_PALETTE.textMuted,
    marginTop: -8,
  },
  checkSquare: {
    width: 48,
    height: 48,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerLink: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  centerLinkText: {
    fontSize: 14,
    fontWeight: '700',
    color: CITIZEN_PALETTE.blue,
  },
  searchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: CITIZEN_PALETTE.inputBg,
    borderWidth: 1,
    borderColor: CITIZEN_PALETTE.inputBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: CITIZEN_PALETTE.navy,
  },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#EBF4FF',
  },
  filterChipActive: {
    backgroundColor: CITIZEN_PALETTE.blue,
  },
  filterChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: CITIZEN_PALETTE.blue,
  },
  vTimelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
  },
  vTimelineDivider: {
    borderBottomWidth: 1,
    borderBottomColor: CITIZEN_PALETTE.divider,
  },
  vTimelineRail: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  vCheckSquare: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: '#EBF4FF',
    borderWidth: 1,
    borderColor: '#C5DDF7',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  vLineConnector: {
    position: 'absolute',
    top: 32,
    width: 2,
    height: 26,
    backgroundColor: '#98C7F5',
    zIndex: 1,
  },
  vRowTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
  },
  vRowSub: {
    fontSize: 12.5,
    color: CITIZEN_PALETTE.textMuted,
    marginTop: 2,
  },
  secHeading: {
    fontSize: 14,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
  },
  evidenceImg: {
    width: '100%',
    height: 155,
    borderRadius: 12,
    backgroundColor: '#E2E8F0',
  },
  inputLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
    marginBottom: 6,
  },
  pillInput: {
    height: 46,
    borderRadius: 13,
    backgroundColor: CITIZEN_PALETTE.inputBg,
    borderWidth: 1,
    borderColor: CITIZEN_PALETTE.inputBorder,
    paddingHorizontal: 14,
    fontSize: 14,
    color: CITIZEN_PALETTE.navy,
  },
  pillInputBtn: {
    height: 46,
    borderRadius: 13,
    backgroundColor: CITIZEN_PALETTE.inputBg,
    borderWidth: 1,
    borderColor: CITIZEN_PALETTE.inputBorder,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
});

const sentStyles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
    gap: 20,
    paddingBottom: 38,
  },
  heroWrap: {
    alignItems: 'center',
    gap: 10,
  },
  badgeArea: {
    width: 104,
    height: 104,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  pulseRing: {
    position: 'absolute',
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: '#10B981',
  },
  checkCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#059669',
    shadowOpacity: 0.28,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  title: {
    fontSize: 30,
    fontWeight: '900',
    color: CITIZEN_PALETTE.navy,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 14.5,
    color: CITIZEN_PALETTE.textMuted,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 310,
  },
  summaryCard: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 12,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  summaryIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: CITIZEN_PALETTE.textMuted,
  },
  summaryValue: {
    fontSize: 14,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
    marginTop: 1,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#059669',
  },
  liveBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#047857',
    letterSpacing: 0.5,
  },
  divider: {
    height: 1,
    backgroundColor: '#EEF2F7',
  },
  actions: {
    gap: 10,
    marginTop: 4,
  },
  doneBtn: {
    height: 46,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  doneBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: CITIZEN_PALETTE.blue,
  },
});

const trackCardStyles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  newReportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0066E8',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    shadowColor: '#0066E8',
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  newReportBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  card: {
    paddingVertical: 14,
    paddingHorizontal: 15,
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  placeWrap: {
    flex: 1,
    gap: 2,
  },
  placeTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
  },
  metaText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: CITIZEN_PALETTE.textMuted,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '800',
  },
  trackContainer: {
    gap: 8,
    paddingTop: 2,
  },
  trackBg: {
    height: 5,
    borderRadius: 3,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
  },
  trackFill: {
    height: 5,
    borderRadius: 3,
  },
  stepsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 4,
  },
  stepItem: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  stepDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepLabel: {
    fontSize: 10.5,
    textAlign: 'center',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 9,
  },
  addressText: {
    flex: 1,
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },
  detailCue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  detailCueText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0066E8',
  },
});
