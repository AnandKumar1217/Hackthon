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
/* ============================================================================
 * C28 — Simple, Single-Screen Profile (No Deep Nesting)
 * ========================================================================== */
const LANG_OPTIONS: Array<{ code: LanguageCode; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'kn', label: 'ಕನ್ನಡ' },
  { code: 'te', label: 'తెలుగు' },
  { code: 'hi', label: 'हिन्दी' },
];

export function ProfileSettingsScreen({
  store,
  language,
  locationDefault = true,
  onChangeLanguage,
  onOpenMyReports,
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

  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState(citizen?.name ?? 'Guest Citizen');
  const [wardId, setWardId] = useState(citizen?.wardId ?? 'ward-151');
  const [gpsUpdating, setGpsUpdating] = useState(false);

  const [locationEnabled, setLocationEnabled] = useState(locationDefault);
  const [nearbyAdvisories, setNearbyAdvisories] = useState(true);
  const [pushReportUpdates, setPushReportUpdates] = useState(true);

  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);

  useAndroidBackHandler(() => {
    if (confirmErase) {
      setConfirmErase(false);
      return true;
    }
    if (editingName) {
      setEditingName(false);
      return true;
    }
    return false;
  });

  useEffect(() => {
    if (citizen) {
      setName(citizen.name);
      setWardId(citizen.wardId);
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(prefsKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (typeof parsed.locationEnabled === 'boolean') setLocationEnabled(parsed.locationEnabled);
          if (typeof parsed.pushForecasts === 'boolean') setNearbyAdvisories(parsed.pushForecasts);
          if (typeof parsed.pushReportUpdates === 'boolean') setPushReportUpdates(parsed.pushReportUpdates);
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
  const homeWardLabel = homeWard?.name.split('/')[0].trim() ?? 'Bengaluru';

  const initials = useMemo(() => {
    const parts = (name || 'C').trim().split(/\s+/);
    return parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
      : (parts[0]?.slice(0, 2) ?? 'CG').toUpperCase();
  }, [name]);

  const persistPrefs = (overrides: Partial<{
    locationEnabled: boolean;
    pushForecasts: boolean;
    pushReportUpdates: boolean;
  }>) => {
    const next = {
      locationEnabled: overrides.locationEnabled ?? locationEnabled,
      pushForecasts: overrides.pushForecasts ?? nearbyAdvisories,
      pushReportUpdates: overrides.pushReportUpdates ?? pushReportUpdates,
    };
    setLocationEnabled(next.locationEnabled);
    setNearbyAdvisories(next.pushForecasts);
    setPushReportUpdates(next.pushReportUpdates);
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
      setNotice({ text: 'Name must be at least 2 characters.', isError: true });
      return;
    }
    try {
      await citizenClient.updateCurrentCitizen({
        name: name.trim(),
        wardId: nextWardId ?? wardId,
        preferredLanguage: language,
      });
      setNotice({ text: 'Profile updated.', isError: false });
      setEditingName(false);
    } catch (err: any) {
      setNotice({ text: err?.message || 'Unable to save profile.', isError: true });
    }
  };

  const handleRefreshGps = async () => {
    setGpsUpdating(true);
    const res = await requestRealDeviceLocation(store.wards);
    setGpsUpdating(false);
    if (res.ok !== true) {
      setNotice({ text: res.message, isError: true });
      return;
    }
    if (res.matchedWard?.id) {
      setWardId(res.matchedWard.id);
      await handleSaveProfile(res.matchedWard.id);
    } else {
      setNotice({ text: `GPS synced: ${res.areaLabel}`, isError: false });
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

  return (
    <SkyBackdrop showWave={false}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.pageTitle}>Profile</Text>

        {notice && (
          <GlassCard
            style={{
              backgroundColor: notice.isError ? '#FEF2F2' : '#ECFDF5',
              borderColor: notice.isError ? '#FECACA' : '#A7F3D0',
              paddingVertical: 10,
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: notice.isError ? '#B91C1C' : '#047857' }}>
              {notice.text}
            </Text>
          </GlassCard>
        )}

        {/* Identity Card */}
        <GlassCard style={profileStyles.identityCard}>
          <View style={profileStyles.identityTop}>
            <View style={profileStyles.avatarCircle}>
              <Text style={profileStyles.avatarText}>{initials}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={profileStyles.userName} numberOfLines={1}>
                  {name || 'Citizen'}
                </Text>
                {citizen?.isGuest && (
                  <View style={profileStyles.guestPill}>
                    <Text style={profileStyles.guestPillText}>Guest</Text>
                  </View>
                )}
              </View>
              <Text style={profileStyles.userEmail} numberOfLines={1}>
                {citizen?.email || 'guest@citizen.demo'}
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => {
                setNotice(null);
                setEditingName((v) => !v);
              }}
              style={profileStyles.editBtn}
            >
              <Ionicons name={editingName ? 'close' : 'pencil'} size={15} color="#0066E8" />
            </TouchableOpacity>
          </View>

          {editingName && (
            <View style={profileStyles.inlineEditRow}>
              <TextInput
                accessibilityLabel="Full name"
                style={[styles.pillInput, { flex: 1, height: 42 }]}
                value={name}
                onChangeText={setName}
                placeholder="Your name"
                placeholderTextColor="#7A90AC"
              />
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => void handleSaveProfile()}
                style={profileStyles.saveMiniBtn}
              >
                <Text style={profileStyles.saveMiniBtnText}>Save</Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={profileStyles.gpsStrip}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
              <Ionicons name="location" size={15} color="#0066E8" />
              <Text style={profileStyles.gpsText} numberOfLines={1}>
                {gpsUpdating ? 'Updating GPS...' : homeWardLabel}
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => void handleRefreshGps()}
              style={profileStyles.gpsRefreshBtn}
            >
              <Ionicons name="locate" size={13} color="#0066E8" />
              <Text style={profileStyles.gpsRefreshText}>Refresh GPS</Text>
            </TouchableOpacity>
          </View>
        </GlassCard>

        {/* Preferences Card (Inline, Zero Nesting) */}
        <GlassCard style={{ gap: 14 }}>
          <Text style={styles.secHeading}>Preferences</Text>

          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: CITIZEN_PALETTE.textMuted }}>
              Language
            </Text>
            <View style={profileStyles.langRow}>
              {LANG_OPTIONS.map((opt) => {
                const active = language === opt.code;
                return (
                  <TouchableOpacity
                    key={opt.code}
                    accessibilityRole="button"
                    onPress={() => onChangeLanguage(opt.code)}
                    style={[profileStyles.langPill, active && profileStyles.langPillActive]}
                  >
                    <Text style={[profileStyles.langPillText, active && { color: '#FFFFFF' }]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={profileStyles.prefDivider} />

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Report status updates</Text>
            <Switch
              value={pushReportUpdates}
              onValueChange={(v) => persistPrefs({ pushReportUpdates: v })}
              trackColor={{ false: '#CBD5E1', true: '#93C5FD' }}
              thumbColor={pushReportUpdates ? '#0066E8' : '#F8FAFC'}
            />
          </View>

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Nearby flood advisories</Text>
            <Switch
              value={nearbyAdvisories}
              onValueChange={(v) => persistPrefs({ pushForecasts: v })}
              trackColor={{ false: '#CBD5E1', true: '#93C5FD' }}
              thumbColor={nearbyAdvisories ? '#0066E8' : '#F8FAFC'}
            />
          </View>

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Device GPS access</Text>
            <Switch
              value={locationEnabled}
              onValueChange={(v) => persistPrefs({ locationEnabled: v })}
              trackColor={{ false: '#CBD5E1', true: '#93C5FD' }}
              thumbColor={locationEnabled ? '#0066E8' : '#F8FAFC'}
            />
          </View>
        </GlassCard>

        {/* Quick Actions Card */}
        <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
          {onOpenMyReports && (
            <MenuListRow
              icon="document-text-outline"
              title="My Reports"
              subtitle="Track live verification status"
              onPress={onOpenMyReports}
            />
          )}
          <MenuListRow
            icon="call-outline"
            title="Emergency Helpline (112)"
            subtitle="Tap to call National Emergency"
            rightBadge="Call 112"
            onPress={() => void callEmergencyNumber('112')}
          />
          <MenuListRow
            icon="trash-outline"
            title="Erase my data"
            subtitle="Anonymize profile and sign out"
            isLast
            onPress={() => setConfirmErase((v) => !v)}
          />
        </GlassCard>

        {confirmErase && (
          <GlassCard style={{ borderColor: '#FECACA', backgroundColor: '#FEF2F2', gap: 10 }}>
            <Text style={{ fontSize: 13, fontWeight: '800', color: '#991B1B' }}>
              Anonymize personal data &amp; sign out?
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
                <Text style={styles.dangerPillText}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </GlassCard>
        )}

        <GradientButton
          title={citizen?.isGuest ? 'Sign In / Register' : 'Sign Out'}
          onPress={onSignOut}
        />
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
