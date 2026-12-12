import React, { useEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type {
  FloodGuardStoreSnapshot,
  LanguageCode,
  Notification,
} from '@floodguard/shared';
import { citizenClient } from '../services/client';
import {
  CITIZEN_PALETTE,
  GlassCard,
  GradientButton,
  MenuListRow,
  SkyBackdrop,
  StepProgressBar,
} from '../components/CitizenUI';
import { useAndroidBackHandler } from '../utils/androidBack';
import { callEmergencyNumber } from '../utils/emergencyDial';
import { requestRealDeviceLocation } from '../utils/deviceLocation';

/* ============================================================================
 * C26 — Notifications & C27 — Advisory Details
 * ========================================================================== */
export function AlertsScreen({
  store,
  onBack,
  onOpenOnMap,
  onOpenReportDetail,
}: {
  store: FloodGuardStoreSnapshot;
  language: LanguageCode;
  onBack: () => void;
  onOpenOnMap?: (incidentId?: string) => void;
  onOpenReportDetail?: (reportId: string) => void;
}) {
  const [catFilter, setCatFilter] = useState<'all' | Notification['category']>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [selectedAlert, setSelectedAlert] = useState<Notification | null>(null);

  useAndroidBackHandler(() => {
    if (selectedAlert) {
      setSelectedAlert(null);
      return true;
    }
    if (showFilters) {
      setShowFilters(false);
      return true;
    }
    return false;
  });

  const alerts = store.notifications.filter((n) => {
    if (n.recipientScope === 'authority') return false;
    if (catFilter !== 'all' && n.category !== catFilter) return false;
    return true;
  });

  /* -------------------- C27: Advisory Details -------------------- */
  if (selectedAlert) {
    const updatedLabel = new Date(selectedAlert.createdAt).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.pageTitle}>Advisory details</Text>
          <Text style={styles.pageSub}>{selectedAlert.title}</Text>

          <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
            <MenuListRow
              icon="location-outline"
              title="Status"
              subtitle={
                selectedAlert.isForecastAdvisory
                  ? 'Simulated forecast advisory · Demo data'
                  : 'Verified incident · Demo data'
              }
            />
            <MenuListRow
              icon="time-outline"
              title="Affected area"
              subtitle={selectedAlert.wardName || 'Silk Board Junction, Bengaluru'}
            />
            <MenuListRow
              icon="menu-outline"
              title="Updated"
              subtitle={updatedLabel}
            />
            <MenuListRow
              icon="shield-checkmark-outline"
              title="Source"
              subtitle="FLOODGUARD demo feed"
              isLast
            />
          </GlassCard>

          <GlassCard style={{ gap: 6 }}>
            <Text style={styles.secHeading}>Details</Text>
            <Text style={{ fontSize: 13.5, color: CITIZEN_PALETTE.textMuted, lineHeight: 19 }}>
              {selectedAlert.message}
            </Text>
          </GlassCard>

          <GradientButton
            title="View on Map"
            onPress={() => {
              const incId = selectedAlert.incidentId;
              setSelectedAlert(null);
              if (onOpenOnMap) onOpenOnMap(incId);
              else onBack();
            }}
          />

          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => setSelectedAlert(null)}
            style={styles.centerLink}
          >
            <Text style={styles.centerLinkText}>Back to Notifications</Text>
          </TouchableOpacity>
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C26: Notifications -------------------- */
  return (
    <SkyBackdrop showWave={false}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.pageTitle}>Notifications</Text>
        <Text style={styles.pageSub}>Advisories and updates for your reports.</Text>

        {showFilters && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {[
              { id: 'all', label: 'All' },
              { id: 'advisory_forecast', label: 'Forecast Advisories' },
              { id: 'confirmed_incident', label: 'Verified Incidents' },
              { id: 'report_update', label: 'Report Updates' },
            ].map((tab) => (
              <TouchableOpacity
                key={tab.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: catFilter === tab.id }}
                style={[styles.chip, catFilter === tab.id && styles.chipActive]}
                onPress={() => setCatFilter(tab.id as typeof catFilter)}
              >
                <Text style={[styles.chipText, catFilter === tab.id && { color: '#FFFFFF' }]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
          {alerts.length === 0 ? (
            <View style={{ paddingVertical: 20, alignItems: 'center' }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: CITIZEN_PALETTE.navy }}>
                No notifications right now
              </Text>
            </View>
          ) : (
            alerts.slice(0, 12).map((al, idx) => {
              const timeStr = new Date(al.createdAt).toLocaleTimeString('en-IN', {
                hour: '2-digit',
                minute: '2-digit',
              });
              const icon =
                idx % 3 === 0 ? 'location-outline' : idx % 3 === 1 ? 'time-outline' : 'menu-outline';
              const subLoc = al.wardName ? `${al.wardName} · ${timeStr}` : timeStr;
              return (
                <MenuListRow
                  key={al.id}
                  icon={icon}
                  title={al.title}
                  subtitle={subLoc}
                  rightBadge={!al.read ? 'New' : undefined}
                  isLast={idx === alerts.slice(0, 12).length - 1}
                  onPress={() => {
                    void citizenClient.markNotificationRead(al.id);
                    const matchedRep = al.incidentId
                      ? store.reports.find((r) => r.incidentId === al.incidentId)
                      : undefined;
                    if (al.category === 'report_update' && matchedRep && onOpenReportDetail) {
                      onOpenReportDetail(matchedRep.id);
                    } else {
                      setSelectedAlert(al);
                    }
                  }}
                />
              );
            })
          )}
        </GlassCard>

        <GradientButton
          title="Mark All as Read"
          onPress={() => void citizenClient.markAllNotificationsRead()}
        />

        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 18 }}>
          <TouchableOpacity onPress={() => setShowFilters((v) => !v)} style={styles.centerLink}>
            <Text style={styles.centerLinkText}>
              {showFilters ? 'Hide Filters' : 'Filter Notifications'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onBack} style={styles.centerLink}>
            <Text style={styles.centerLinkText}>Back</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SkyBackdrop>
  );
}

/* ============================================================================
 * C28–C35 — Profile Hub, Edit Profile, Settings, Notif Prefs, Accessibility,
 * Privacy & Account, Safety & Help, Track a Report
 * ========================================================================== */
type ProfileSubView =
  | 'hub'
  | 'edit_profile'
  | 'settings'
  | 'notif_prefs'
  | 'accessibility'
  | 'privacy'
  | 'safety_help'
  | 'track_report';

export function ProfileSettingsScreen({
  store,
  language,
  locationDefault = true,
  onChangeLanguage,
  onOpenMyReports,
  onOpenReportDetail,
  onSignOut,
}: {
  store: FloodGuardStoreSnapshot;
  language: LanguageCode;
  locationDefault?: boolean;
  onChangeLanguage: (lang: LanguageCode) => void;
  onOpenMyReports?: () => void;
  onOpenReportDetail?: (reportId: string) => void;
  onSignOut: () => void;
}) {
  const citizen =
    store.citizens.find((c) => c.id === store.currentCitizenId) ?? store.citizens[0];
  const prefsKey = `fg_citizen_prefs_${citizen?.id ?? 'default'}`;

  const [subView, setSubView] = useState<ProfileSubView>('hub');
  const [name, setName] = useState(citizen?.name ?? 'Guest Citizen');
  const [wardId, setWardId] = useState(citizen?.wardId ?? 'ward-151');
  const [gpsUpdating, setGpsUpdating] = useState(false);

  const [locationEnabled, setLocationEnabled] = useState(locationDefault);
  const [nearbyAdvisories, setNearbyAdvisories] = useState(true);
  const [pushReportUpdates, setPushReportUpdates] = useState(true);
  const [safetyAnnouncements, setSafetyAnnouncements] = useState(true);
  const [textSizePref, setTextSizePref] = useState<'Follow device' | 'Large'>('Follow device');
  const [reducedMotionPref, setReducedMotionPref] = useState<'Follow device' | 'Reduced'>('Follow device');
  const [optionalTelemetry, setOptionalTelemetry] = useState(false);

  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);
  const [privacyDetail, setPrivacyDetail] = useState<'visibility' | 'location' | 'policy' | null>(null);
  const [helpDetail, setHelpDetail] = useState<string | null>(null);

  useAndroidBackHandler(() => {
    if (privacyDetail) {
      setPrivacyDetail(null);
      return true;
    }
    if (helpDetail) {
      setHelpDetail(null);
      return true;
    }
    if (confirmErase) {
      setConfirmErase(false);
      return true;
    }
    if (subView === 'notif_prefs' || subView === 'accessibility') {
      setSubView('settings');
      return true;
    }
    if (subView !== 'hub') {
      setSubView('hub');
      return true;
    }
    return false;
  });

  // C35 Track a report state
  const [trackRefInput, setTrackRefInput] = useState('');
  const [trackCodeInput, setTrackCodeInput] = useState('');
  const [trackError, setTrackError] = useState('');

  useEffect(() => {
    if (citizen) {
      setName(citizen.name);
      setWardId(citizen.wardId);
    }
    if (citizenClient.getMyGranularConsents) {
      void citizenClient
        .getMyGranularConsents()
        .then((consents) => {
          const telemetry = Array.isArray(consents)
            ? consents.find((c: any) => c.consent_type === 'optional_analytics_telemetry')
            : null;
          if (telemetry && typeof telemetry.granted === 'boolean') {
            setOptionalTelemetry(telemetry.granted);
          }
        })
        .catch(() => {});
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(prefsKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (typeof parsed.locationEnabled === 'boolean') setLocationEnabled(parsed.locationEnabled);
          if (typeof parsed.pushForecasts === 'boolean') setNearbyAdvisories(parsed.pushForecasts);
          if (typeof parsed.pushReportUpdates === 'boolean') setPushReportUpdates(parsed.pushReportUpdates);
          if (typeof parsed.safetyAnnouncements === 'boolean') setSafetyAnnouncements(parsed.safetyAnnouncements);
        }
      }
    } catch {
      // Ignore storage error
    }
  }, [citizen?.id, citizen?.name, citizen?.wardId, prefsKey]);

  const homeWard = useMemo(
    () => store.wards.find((w) => w.id === wardId) ?? store.wards[1] ?? store.wards[0],
    [store.wards, wardId],
  );
  const homeWardLabel = homeWard?.name.split('/')[0].trim() ?? 'HSR Layout';

  const persistPrefs = (overrides: Partial<{
    locationEnabled: boolean;
    pushForecasts: boolean;
    pushReportUpdates: boolean;
    safetyAnnouncements: boolean;
  }>) => {
    const next = {
      locationEnabled: overrides.locationEnabled ?? locationEnabled,
      pushForecasts: overrides.pushForecasts ?? nearbyAdvisories,
      pushReportUpdates: overrides.pushReportUpdates ?? pushReportUpdates,
      safetyAnnouncements: overrides.safetyAnnouncements ?? safetyAnnouncements,
    };
    setLocationEnabled(next.locationEnabled);
    setNearbyAdvisories(next.pushForecasts);
    setPushReportUpdates(next.pushReportUpdates);
    setSafetyAnnouncements(next.safetyAnnouncements);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(prefsKey, JSON.stringify(next));
      }
    } catch {
      // Ignore storage error
    }
  };

  const handleSaveProfile = async (nextWardId?: string) => {
    if (name.trim().length < 2) {
      setNotice({ text: 'Full Name must be at least 2 characters.', isError: true });
      return;
    }
    try {
      await citizenClient.updateCurrentCitizen({
        name: name.trim(),
        wardId: nextWardId ?? wardId,
        preferredLanguage: language,
      });
      setNotice({ text: 'Profile changes saved.', isError: false });
      setSubView('hub');
    } catch (err: any) {
      setNotice({ text: err?.message || 'Unable to save profile changes.', isError: true });
    }
  };

  const handleEraseData = async () => {
    try {
      await citizenClient.deleteMyData();
      onSignOut();
    } catch (err: any) {
      setNotice({ text: err?.message || 'Unable to erase personal data right now.', isError: true });
    }
  };

  const langDisplay =
    language === 'kn' ? 'ಕನ್ನಡ' : language === 'te' ? 'తెలుగు' : language === 'hi' ? 'हिन्दी' : 'English';

  /* -------------------- C29: Edit Profile -------------------- */
  if (subView === 'edit_profile') {
    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.pageTitle}>Edit profile</Text>
          <Text style={styles.pageSub}>Update your details and preferred area.</Text>

          <GlassCard style={{ gap: 14 }}>
            <View>
              <Text style={styles.fieldLabel}>Full name</Text>
              <TextInput
                accessibilityLabel="Full name"
                style={styles.pillInput}
                value={name}
                onChangeText={setName}
                placeholder="Enter full name"
                placeholderTextColor="#7A90AC"
              />
            </View>
            <View>
              <Text style={styles.fieldLabel}>Email address</Text>
              <View style={styles.pillInputReadonly}>
                <Text style={{ fontSize: 14, color: '#64748B' }}>
                  {citizen?.email || 'guest@citizen.demo'}
                </Text>
              </View>
            </View>
            <View>
              <Text style={styles.fieldLabel}>Preferred location (Device GPS)</Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={async () => {
                  setGpsUpdating(true);
                  const res = await requestRealDeviceLocation(store.wards);
                  setGpsUpdating(false);
                  if (!res.ok) {
                    setNotice({ text: res.message, isError: true });
                    return;
                  }
                  if (res.matchedWard?.id) {
                    setWardId(res.matchedWard.id);
                    await handleSaveProfile(res.matchedWard.id);
                  } else {
                    setNotice({ text: `GPS locked: ${res.areaLabel}`, isError: false });
                  }
                }}
                style={styles.selectorField}
              >
                <Text style={styles.selectorText}>
                  {gpsUpdating ? 'Updating via device GPS...' : homeWardLabel}
                </Text>
                <Ionicons name="locate" size={16} color={CITIZEN_PALETTE.blue} />
              </TouchableOpacity>
            </View>
            {notice ? (
              <Text style={{ fontSize: 12, color: notice.isError ? '#B91C1C' : '#047857', fontWeight: '700' }}>
                {notice.text}
              </Text>
            ) : null}
          </GlassCard>

          <GradientButton title="Save Changes" onPress={() => void handleSaveProfile()} />

          <TouchableOpacity onPress={() => setSubView('hub')} style={styles.centerLink}>
            <Text style={styles.centerLinkText}>Back to Profile</Text>
          </TouchableOpacity>
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C30: Settings -------------------- */
  if (subView === 'settings') {
    const langOrder: LanguageCode[] = ['en', 'kn', 'te', 'hi'];
    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.pageTitle}>Settings</Text>
          <Text style={styles.pageSub}>Manage your experience.</Text>

          <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
            <MenuListRow
              icon="location-outline"
              title="Language"
              subtitle={langDisplay}
              onPress={() => {
                const next = langOrder[(langOrder.indexOf(language) + 1) % langOrder.length];
                onChangeLanguage(next);
              }}
            />
            <MenuListRow
              icon="time-outline"
              title="Notifications"
              subtitle="Manage alerts"
              onPress={() => setSubView('notif_prefs')}
            />
            <MenuListRow
              icon="menu-outline"
              title="Location access"
              subtitle={locationEnabled ? 'While using the app' : 'Disabled (manual pin only)'}
              onPress={() => persistPrefs({ locationEnabled: !locationEnabled })}
            />
            <MenuListRow
              icon="shield-checkmark-outline"
              title="Accessibility"
              subtitle="Follow device preferences"
              onPress={() => setSubView('accessibility')}
            />
            <MenuListRow
              icon="locate-outline"
              title="Privacy and account"
              subtitle="View settings"
              isLast
              onPress={() => setSubView('privacy')}
            />
          </GlassCard>

          <GradientButton title="Done" onPress={() => setSubView('hub')} />
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C31: Notification Preferences -------------------- */
  if (subView === 'notif_prefs') {
    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.pageTitle}>Notification preferences</Text>
          <Text style={styles.pageSub}>Choose which updates appear in the app.</Text>

          <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
            <MenuListRow
              icon="location-outline"
              title="Nearby advisories"
              subtitle={nearbyAdvisories ? 'On' : 'Off'}
              onPress={() => persistPrefs({ pushForecasts: !nearbyAdvisories })}
            />
            <MenuListRow
              icon="time-outline"
              title="Report updates"
              subtitle={pushReportUpdates ? 'On' : 'Off'}
              onPress={() => persistPrefs({ pushReportUpdates: !pushReportUpdates })}
            />
            <MenuListRow
              icon="menu-outline"
              title="Safety announcements"
              subtitle={safetyAnnouncements ? 'On' : 'Off'}
              onPress={() => persistPrefs({ safetyAnnouncements: !safetyAnnouncements })}
            />
            <MenuListRow
              icon="shield-checkmark-outline"
              title="Push notifications"
              subtitle="Disconnected (in-app stream active)"
              isLast
            />
          </GlassCard>

          <GradientButton
            title="Save Preferences"
            onPress={() => {
              setNotice({ text: 'Notification preferences saved locally.', isError: false });
              setSubView('settings');
            }}
          />
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C32: Accessibility -------------------- */
  if (subView === 'accessibility') {
    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.pageTitle}>Accessibility</Text>
          <Text style={styles.pageSub}>Adjust how the app looks and moves.</Text>

          <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
            <MenuListRow
              icon="location-outline"
              title="Text size"
              subtitle={textSizePref}
              onPress={() =>
                setTextSizePref((p) => (p === 'Follow device' ? 'Large' : 'Follow device'))
              }
            />
            <MenuListRow
              icon="time-outline"
              title="Reduced motion"
              subtitle={reducedMotionPref}
              onPress={() =>
                setReducedMotionPref((p) => (p === 'Follow device' ? 'Reduced' : 'Follow device'))
              }
            />
            <MenuListRow
              icon="menu-outline"
              title="Map display"
              subtitle="Map and list available"
              isLast
            />
          </GlassCard>

          <GradientButton title="Save Preferences" onPress={() => setSubView('settings')} />
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C33: Privacy and Account -------------------- */
  if (subView === 'privacy') {
    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.pageTitle}>Privacy and account</Text>
          <Text style={styles.pageSub}>Manage the information you share.</Text>

          <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
            <MenuListRow
              icon="location-outline"
              title="Evidence visibility"
              subtitle="View who can see uploads"
              onPress={() => setPrivacyDetail(privacyDetail === 'visibility' ? null : 'visibility')}
            />
            <MenuListRow
              icon="time-outline"
              title="Location sharing"
              subtitle="Review permissions"
              onPress={() => setPrivacyDetail(privacyDetail === 'location' ? null : 'location')}
            />
            <MenuListRow
              icon="menu-outline"
              title="Account actions"
              subtitle="Manage your account & erasure"
              onPress={() => setConfirmErase((v) => !v)}
            />
            <MenuListRow
              icon="shield-checkmark-outline"
              title="Privacy policy"
              subtitle="Read the policy"
              isLast
              onPress={() => setPrivacyDetail(privacyDetail === 'policy' ? null : 'policy')}
            />
          </GlassCard>

          {privacyDetail === 'visibility' && (
            <GlassCard style={{ gap: 6 }}>
              <Text style={styles.secHeading}>Evidence Visibility</Text>
              <Text style={{ fontSize: 12.5, color: CITIZEN_PALETTE.textMuted, lineHeight: 18 }}>
                Uploaded photos are kept private with signed URLs and EXIF metadata stripped. Only authorized operators review submitted evidence.
              </Text>
            </GlassCard>
          )}

          {privacyDetail === 'location' && (
            <GlassCard style={{ gap: 10 }}>
              <Text style={styles.secHeading}>Location &amp; Optional Consent</Text>
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>Optional UX Analytics Telemetry</Text>
                <Switch
                  value={optionalTelemetry}
                  onValueChange={(v) => {
                    setOptionalTelemetry(v);
                    void citizenClient
                      .updateMyGranularConsent?.('optional_analytics_telemetry', v)
                      .catch(() => {});
                  }}
                />
              </View>
            </GlassCard>
          )}

          {privacyDetail === 'policy' && (
            <GlassCard style={{ gap: 6 }}>
              <Text style={styles.secHeading}>FLOODGUARD Privacy Notice</Text>
              <Text style={{ fontSize: 12.5, color: CITIZEN_PALETTE.textMuted, lineHeight: 18 }}>
                Personal contact details are never displayed publicly. Declining optional analytics never blocks emergency flood reporting.
              </Text>
            </GlassCard>
          )}

          {confirmErase && (
            <GlassCard style={{ borderColor: '#FECACA', backgroundColor: '#FEF2F2', gap: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#991B1B' }}>
                Anonymize My Personal Data
              </Text>
              <Text style={{ fontSize: 12, color: '#7F1D1D', lineHeight: 17 }}>
                Permanently anonymize your profile record and sign out of this session?
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  style={[styles.chip, { flex: 1, alignItems: 'center' }]}
                  onPress={() => setConfirmErase(false)}
                >
                  <Text style={styles.chipText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.dangerPillBtn, { flex: 1, paddingVertical: 8 }]}
                  onPress={() => void handleEraseData()}
                >
                  <Text style={styles.dangerPillText}>Confirm Erasure</Text>
                </TouchableOpacity>
              </View>
            </GlassCard>
          )}

          <GradientButton title="Done" onPress={() => setSubView('hub')} />
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C34: Safety and Help -------------------- */
  if (subView === 'safety_help') {
    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.pageTitle}>Safety and Help</Text>
          <Text style={styles.pageSub}>
            Find safety information and help with your reports.
          </Text>

          <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
            <MenuListRow
              icon="location-outline"
              title="Flood safety resources"
              subtitle="Read official guidance"
              onPress={() =>
                setHelpDetail(
                  'Never walk, drive, or ride through submerged underpasses or flowing storm drains. Watch out for downed power lines.',
                )
              }
            />
            <MenuListRow
              icon="call-outline"
              title="Immediate danger — Call 112"
              subtitle="Tap to open phone dialer for emergency help (or 1533 BBMP)"
              rightBadge="Call 112"
              onPress={() => {
                setHelpDetail(
                  'Emergency Helplines: Dial 112 (National Emergency) or 1533 (BBMP Flood Control Room).',
                );
                void callEmergencyNumber('112');
              }}
            />
            <MenuListRow
              icon="menu-outline"
              title="Report statuses"
              subtitle="Understand verification and response updates"
              onPress={() => setSubView('track_report')}
            />
            <MenuListRow
              icon="shield-checkmark-outline"
              title="Contact support"
              subtitle="Get help with FLOODGUARD"
              isLast
              onPress={() =>
                setHelpDetail(
                  'Use Track a Report with your FG reference code or check My Reports to monitor authority verification progress.',
                )
              }
            />
          </GlassCard>

          {helpDetail && (
            <GlassCard style={{ backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }}>
              <Text style={{ fontSize: 13, color: '#92400E', lineHeight: 19, fontWeight: '600' }}>
                {helpDetail}
              </Text>
            </GlassCard>
          )}

          <GradientButton
            title="Call 112 (Emergency)"
            onPress={() => void callEmergencyNumber('112')}
          />

          <TouchableOpacity onPress={() => setSubView('hub')} style={styles.centerLink}>
            <Text style={styles.centerLinkText}>Back to Profile</Text>
          </TouchableOpacity>
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C35: Track a Report -------------------- */
  if (subView === 'track_report') {
    const handleFindReport = () => {
      setTrackError('');
      const q = trackRefInput.trim().toLowerCase();
      if (!q) {
        setTrackError('Enter your report reference (e.g. FG-DEMO-...) to search.');
        return;
      }
      const match = store.reports.find(
        (r) =>
          r.id.toLowerCase() === q ||
          (r.referenceCode ?? '').toLowerCase() === q ||
          (r.referenceCode ?? '').toLowerCase().includes(q),
      );
      if (!match) {
        setTrackError(`No report matching "${trackRefInput.trim()}" found in this session.`);
        return;
      }
      if (onOpenReportDetail) {
        onOpenReportDetail(match.id);
      } else if (onOpenMyReports) {
        onOpenMyReports();
      }
    };

    return (
      <SkyBackdrop showWave>
        <ScrollView contentContainerStyle={styles.scroll}>
          <StepProgressBar step={1} total={1} />
          <Text style={styles.pageTitle}>Track a report</Text>
          <Text style={styles.pageSub}>Enter your report reference and tracking code.</Text>

          <GlassCard style={{ gap: 14 }}>
            <View>
              <Text style={styles.fieldLabel}>Report reference</Text>
              <TextInput
                accessibilityLabel="Report reference"
                style={styles.pillInput}
                value={trackRefInput}
                onChangeText={setTrackRefInput}
                placeholder="Enter report reference"
                placeholderTextColor="#7A90AC"
              />
            </View>
            <View>
              <Text style={styles.fieldLabel}>Private tracking code</Text>
              <TextInput
                accessibilityLabel="Private tracking code"
                style={styles.pillInput}
                value={trackCodeInput}
                onChangeText={setTrackCodeInput}
                placeholder="Enter private tracking code"
                placeholderTextColor="#7A90AC"
              />
            </View>
            {trackError ? (
              <Text style={{ fontSize: 12, color: '#B91C1C', fontWeight: '600' }}>
                {trackError}
              </Text>
            ) : null}
          </GlassCard>

          <GradientButton title="Find My Report" onPress={handleFindReport} />

          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => setSubView('safety_help')}
            style={styles.centerLink}
          >
            <Text style={styles.centerLinkText}>Need help finding your reference?</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => setSubView('hub')}
            style={styles.centerLink}
          >
            <Text style={styles.centerLinkText}>Back to Profile</Text>
          </TouchableOpacity>
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C28: Profile Hub -------------------- */
  return (
    <SkyBackdrop showWave={false}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.pageTitle}>Profile</Text>
        <Text style={styles.pageSub}>
          {name || 'Citizen'} · Bengaluru
        </Text>

        {citizen?.isGuest && (
          <GlassCard style={{ backgroundColor: '#FFFBEB', borderColor: '#FDE68A', gap: 4 }}>
            <Text style={{ fontWeight: '800', color: '#92400E', fontSize: 13 }}>
              Temporary Guest Session
            </Text>
            <Text style={{ fontSize: 12, color: '#78350F', lineHeight: 17 }}>
              Sign out below to register or log in with a permanent citizen account.
            </Text>
          </GlassCard>
        )}

        {notice && (
          <GlassCard
            style={{
              backgroundColor: notice.isError ? '#FEF2F2' : '#ECFDF5',
              borderColor: notice.isError ? '#FECACA' : '#A7F3D0',
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: notice.isError ? '#B91C1C' : '#047857' }}>
              {notice.text}
            </Text>
          </GlassCard>
        )}

        <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
          <MenuListRow
            icon="location-outline"
            title="Edit profile"
            subtitle="Personal details"
            onPress={() => {
              setNotice(null);
              setSubView('edit_profile');
            }}
          />
          <MenuListRow
            icon="locate-outline"
            title="Current GPS area"
            subtitle={gpsUpdating ? 'Updating via device GPS...' : homeWardLabel}
            onPress={async () => {
              setGpsUpdating(true);
              const res = await requestRealDeviceLocation(store.wards);
              setGpsUpdating(false);
              if (!res.ok) {
                setNotice({ text: res.message, isError: true });
                return;
              }
              if (res.matchedWard?.id) {
                setWardId(res.matchedWard.id);
                await handleSaveProfile(res.matchedWard.id);
              } else {
                setNotice({ text: `GPS updated: ${res.areaLabel}`, isError: false });
              }
            }}
          />
          <MenuListRow
            icon="menu-outline"
            title="My Reports"
            subtitle="View submissions"
            onPress={() => {
              if (onOpenMyReports) onOpenMyReports();
              else setSubView('track_report');
            }}
          />
          <MenuListRow
            icon="shield-checkmark-outline"
            title="Settings"
            subtitle="Manage preferences"
            onPress={() => setSubView('settings')}
          />
          <MenuListRow
            icon="locate-outline"
            title="Privacy"
            subtitle="Account and data controls"
            onPress={() => setSubView('privacy')}
          />
          <MenuListRow
            icon="help-circle-outline"
            title="Safety & Help"
            subtitle="Emergency guidance & Track a report"
            isLast
            onPress={() => setSubView('safety_help')}
          />
        </GlassCard>

        <GradientButton title="Sign Out" onPress={onSignOut} />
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
  centerLink: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  centerLinkText: {
    fontSize: 14,
    fontWeight: '700',
    color: CITIZEN_PALETTE.blue,
  },
  secHeading: {
    fontSize: 15,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#EBF4FF',
    borderWidth: 1,
    borderColor: '#C5DDF7',
  },
  chipActive: {
    backgroundColor: CITIZEN_PALETTE.blue,
    borderColor: CITIZEN_PALETTE.blue,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: CITIZEN_PALETTE.blue,
  },
  fieldLabel: {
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
  pillInputReadonly: {
    height: 46,
    borderRadius: 13,
    backgroundColor: '#EEF4FA',
    borderWidth: 1,
    borderColor: CITIZEN_PALETTE.inputBorder,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  selectorField: {
    height: 46,
    borderRadius: 13,
    backgroundColor: CITIZEN_PALETTE.inputBg,
    borderWidth: 1,
    borderColor: CITIZEN_PALETTE.inputBorder,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectorText: {
    fontSize: 14,
    color: CITIZEN_PALETTE.navy,
    fontWeight: '600',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  switchLabel: {
    fontSize: 13,
    color: CITIZEN_PALETTE.navy,
    fontWeight: '600',
    flex: 1,
    paddingRight: 8,
  },
  dangerPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 999,
    paddingVertical: 11,
  },
  dangerPillText: {
    color: '#B91C1C',
    fontWeight: '700',
    fontSize: 13.5,
  },
});

const profileStyles = StyleSheet.create({
  identityCard: {
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 15,
  },
  identityTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#0066E8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  userName: {
    fontSize: 17,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
  },
  userEmail: {
    fontSize: 12.5,
    color: CITIZEN_PALETTE.textMuted,
  },
  guestPill: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  guestPillText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#92400E',
  },
  editBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  saveMiniBtn: {
    height: 42,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: '#0066E8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveMiniBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  gpsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  gpsText: {
    fontSize: 13,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
    flex: 1,
  },
  gpsRefreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  gpsRefreshText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0066E8',
  },
  langRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  langPill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  langPillActive: {
    backgroundColor: '#0066E8',
    borderColor: '#0066E8',
  },
  langPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
  },
  prefDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
  },
});
