import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { type FloodGuardStoreSnapshot, type LanguageCode } from '@floodguard/shared';
import { useAndroidBackHandler } from '../utils/androidBack';
import {
  type ActiveCitizenLocation,
  hasSilentLocationPermission,
  requestRealDeviceLocation,
} from '../utils/deviceLocation';
import { getIncidentSymbolSpec } from '../utils/incidentSymbols';
import {
  CITIZEN_PALETTE,
  DemoMapCard,
  GlassCard,
  GradientButton,
  MenuListRow,
  SeverityPill,
  SkyBackdrop,
  StatusPill,
} from '../components/CitizenUI';

type MapScreenMode = 'main' | 'filters' | 'preview' | 'list';

export function FloodMapScreen({
  store,
  language: _language = 'en',
  activeLocation,
  onUpdateLocation,
  selectedIncidentId,
  onSelectIncident,
  onOpenAlternateRoute,
  onReportHere,
}: {
  store: FloodGuardStoreSnapshot;
  language?: LanguageCode;
  activeLocation?: ActiveCitizenLocation | null;
  onUpdateLocation?: (loc: ActiveCitizenLocation) => void;
  selectedIncidentId?: string;
  onSelectIncident: (id: string) => void;
  onOpenAlternateRoute?: () => void;
  onReportHere: (ctx?: {
    wardId: string;
    addressLabel: string;
    lat: number;
    lng: number;
    mapX: number;
    mapY: number;
  }) => void;
}) {
  const [screenMode, setScreenMode] = useState<MapScreenMode>(() =>
    selectedIncidentId ? 'preview' : 'main',
  );
  const [showVerified, setShowVerified] = useState(true);
  const [showUnverified, setShowUnverified] = useState(true);
  const [showRoadAdvisories, setShowRoadAdvisories] = useState(true);
  const [showHistorical, setShowHistorical] = useState(true);
  const [timeRange, setTimeRange] = useState<'24h' | '7d' | 'all'>('24h');
  const [zoom, setZoom] = useState(1);
  const [, setMapInteracting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (activeLocation || !onUpdateLocation) return;
    let active = true;
    void (async () => {
      const granted = await hasSilentLocationPermission();
      if (!granted || !active) return;
      const res = await requestRealDeviceLocation(store.wards);
      if (!active || res.ok !== true) return;
      onUpdateLocation({
        label: res.areaLabel,
        wardId: res.matchedWard?.id,
        lat: res.lat,
        lng: res.lng,
        accuracyMeters: res.accuracyMeters,
        source: 'gps',
        updatedAt: new Date().toISOString(),
      });
    })();
    return () => {
      active = false;
    };
  }, [activeLocation, onUpdateLocation, store.wards]);

  useEffect(() => {
    if (selectedIncidentId && store.incidents.some((i) => i.id === selectedIncidentId)) {
      setScreenMode('preview');
    } else if (!selectedIncidentId && screenMode === 'preview') {
      setScreenMode('main');
    }
  }, [selectedIncidentId, store.incidents, screenMode]);

  useAndroidBackHandler(() => {
    if (screenMode !== 'main') {
      if (screenMode === 'preview') {
        onSelectIncident('');
      }
      setScreenMode('main');
      return true;
    }
    return false;
  });

  const citizen =
    store.citizens.find((c) => c.id === store.currentCitizenId) ?? store.citizens[0];
  const homeWard =
    store.wards.find((w) => w.id === citizen?.wardId) ?? store.wards[1] ?? store.wards[0];

  const filtered = store.incidents.filter((inc) => {
    if (inc.status === 'resolved' || inc.status === 'closed' || inc.status === 'rejected') {
      return false;
    }
    const isUnv = inc.status === 'unverified' || inc.status === 'acknowledged';
    if (isUnv && !showUnverified) return false;
    if (!isUnv && !showVerified) return false;
    const q = searchQuery.trim().toLowerCase();
    if (
      q &&
      !inc.title.toLowerCase().includes(q) &&
      !inc.wardName.toLowerCase().includes(q) &&
      !(inc.addressLabel || '').toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  const selected =
    filtered.find((i) => i.id === selectedIncidentId) ??
    store.incidents.find(
      (i) =>
        i.id === selectedIncidentId &&
        i.status !== 'resolved' &&
        i.status !== 'closed' &&
        i.status !== 'rejected',
    );
  const matchedSearchWard = searchQuery.trim()
    ? store.wards.find((w) => w.name.toLowerCase().includes(searchQuery.trim().toLowerCase()))
    : undefined;

  /* -------------------- C13: Map Filters -------------------- */
  if (screenMode === 'filters') {
    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.pageTitle}>Map filters</Text>
          <Text style={styles.pageSub}>Choose the information you want to see.</Text>

          <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
            <MenuListRow
              icon="location-outline"
              title="Verified incidents"
              subtitle={showVerified ? 'On' : 'Off'}
              rightBadge={showVerified ? 'On' : 'Off'}
              onPress={() => setShowVerified((v) => !v)}
            />
            <MenuListRow
              icon="time-outline"
              title="Unverified reports"
              subtitle={showUnverified ? 'On' : 'Off'}
              rightBadge={showUnverified ? 'On' : 'Off'}
              onPress={() => setShowUnverified((v) => !v)}
            />
            <MenuListRow
              icon="menu-outline"
              title="Road advisories"
              subtitle={showRoadAdvisories ? 'On' : 'Off'}
              rightBadge={showRoadAdvisories ? 'On' : 'Off'}
              onPress={() => setShowRoadAdvisories((v) => !v)}
            />
            <MenuListRow
              icon="shield-checkmark-outline"
              title="Historical hotspots"
              subtitle={showHistorical ? 'On (Archival only — never live flooding)' : 'Off'}
              rightBadge={showHistorical ? 'On' : 'Off'}
              onPress={() => setShowHistorical((v) => !v)}
            />
            <MenuListRow
              icon="locate-outline"
              title="Time range"
              subtitle={timeRange === '24h' ? 'Past 24 hours' : timeRange === '7d' ? 'Past 7 days' : 'All'}
              isLast
              onPress={() =>
                setTimeRange((prev) => (prev === '24h' ? '7d' : prev === '7d' ? 'all' : '24h'))
              }
            />
          </GlassCard>

          <GradientButton title="Apply Filters" onPress={() => setScreenMode('main')} />

          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => {
              setShowVerified(true);
              setShowUnverified(true);
              setShowRoadAdvisories(true);
              setShowHistorical(false);
              setTimeRange('24h');
            }}
            style={styles.centerLink}
          >
            <Text style={styles.centerLinkText}>Reset Filters</Text>
          </TouchableOpacity>
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- Accessible Incident List Mode -------------------- */
  if (screenMode === 'list') {
    const listIncidents = store.incidents.filter(
      (i) => i.status !== 'resolved' && i.status !== 'closed' && i.status !== 'rejected',
    );
    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={styles.pageTitle}>Incident List</Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Back to Flood Map"
              onPress={() => setScreenMode('main')}
              style={styles.filterBadgeBtn}
            >
              <Ionicons name="arrow-back" size={14} color="#0F172A" />
              <Text style={styles.filterBadgeBtnText}>Map</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.pageSub}>
            {listIncidents.length} active incident(s) in Bengaluru
          </Text>

          {listIncidents.length === 0 ? (
            <GlassCard style={{ alignItems: 'center', gap: 10, paddingVertical: 24 }}>
              <Text style={{ color: CITIZEN_PALETTE.textMuted, textAlign: 'center' }}>
                No incidents reported right now.
              </Text>
            </GlassCard>
          ) : (
            listIncidents.map((inc) => {
              const spec = getIncidentSymbolSpec(inc);
              return (
                <TouchableOpacity
                  key={inc.id}
                  accessibilityRole="button"
                  onPress={() => {
                    onSelectIncident(inc.id);
                    setScreenMode('preview');
                  }}
                >
                  <GlassCard style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={styles.listRef}>
                        {spec.shortLabel} · {inc.wardName.split('/')[0].trim()}
                      </Text>
                      <SeverityPill severity={inc.severity} />
                    </View>
                    <Text style={styles.listTitle}>{inc.title}</Text>
                    <StatusPill status={inc.status} />
                  </GlassCard>
                </TouchableOpacity>
              );
            })
          )}

          <GradientButton title="Back to Flood Map" onPress={() => setScreenMode('main')} />
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C12: Full-Screen Interactive Flood Map -------------------- */
  return (
    <View style={styles.fullMapRoot}>
      <DemoMapCard
        incidents={filtered}
        wards={store.wards}
        hotspots={store.hotspots}
        userLocation={
          activeLocation
            ? {
                lat: activeLocation.lat,
                lng: activeLocation.lng,
                label: activeLocation.label,
                accuracyMeters: activeLocation.accuracyMeters,
              }
            : null
        }
        focusWard={homeWard}
        searchFocusWard={matchedSearchWard}
        selectedIncidentId={screenMode === 'preview' ? selected?.id : undefined}
        showVerified={showVerified}
        showUnverified={showUnverified}
        showHistorical={showHistorical}
        zoom={zoom}
        onZoomIn={() => setZoom((z) => Math.min(2.5, +(z + 0.5).toFixed(2)))}
        onZoomOut={() => setZoom((z) => Math.max(0.25, +(z - 0.5).toFixed(2)))}
        onMapTouchStateChange={setMapInteracting}
        onSelectIncident={(id) => {
          onSelectIncident(id);
          setScreenMode('preview');
        }}
        fillParent
        hideFooter
        hideTopBadge
        controlsBottomOffset={screenMode === 'preview' && selected ? 235 : 78}
      />

      {/* Floating Search Bar at Top */}
      <View style={styles.floatingTopWrap} pointerEvents="box-none">
        <View style={styles.floatingSearchBar}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Open map filters"
            onPress={() => setScreenMode('filters')}
            style={styles.searchMenuBtn}
          >
            <Ionicons name="options-outline" size={20} color="#0F172A" />
          </TouchableOpacity>
          <TextInput
            accessibilityLabel="Search places or incidents"
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search places or flood spots"
            placeholderTextColor="#64748B"
            style={styles.searchInput}
            returnKeyType="search"
          />
          {searchQuery ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => setSearchQuery('')}
              style={styles.searchClearBtn}
            >
              <Ionicons name="close-circle" size={18} color="#94A3B8" />
            </TouchableOpacity>
          ) : null}
        </View>

        {screenMode !== 'preview' && (
          <View style={styles.floatingHintPill} pointerEvents="none">
            <Ionicons name="water" size={13} color="#0284C7" />
            <Text style={styles.floatingHintText} numberOfLines={1}>
              {searchQuery
                ? `${filtered.length} matching incident(s)`
                : `Tap any symbol for details · ${filtered.length} active`}
            </Text>
          </View>
        )}
      </View>

      {/* Single Clean Incident Preview Card OR Bottom 2-Button Dock */}
      {screenMode === 'preview' && selected ? (
        (() => {
          const spec = getIncidentSymbolSpec(selected);
          const timeLabel = new Date(selected.updatedAt || selected.createdAt).toLocaleTimeString(
            'en-IN',
            { hour: '2-digit', minute: '2-digit' },
          );
          return (
            <View style={styles.previewSheetCard}>
              <View style={styles.previewTopRow}>
                <View style={[styles.previewTypePill, { backgroundColor: `${spec.color}16` }]}>
                  <Ionicons
                    name={
                      spec.kind === 'accident'
                        ? 'car'
                        : spec.kind === 'tree_hazard'
                          ? 'warning'
                          : spec.kind === 'basement'
                            ? 'home'
                            : 'water'
                    }
                    size={13}
                    color={spec.color}
                  />
                  <Text style={[styles.previewTypeText, { color: spec.color }]}>
                    {spec.shortLabel}
                  </Text>
                </View>

                <View style={styles.previewBadgeGroup}>
                  <SeverityPill severity={selected.severity} />
                  <StatusPill status={selected.status} />
                </View>

                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Close incident preview"
                  onPress={() => {
                    onSelectIncident('');
                    setScreenMode('main');
                  }}
                  style={styles.previewCloseBtn}
                >
                  <Ionicons name="close" size={18} color="#475569" />
                </TouchableOpacity>
              </View>

              <Text style={styles.previewTitle} numberOfLines={2}>
                {selected.title}
              </Text>
              <Text style={styles.previewMeta} numberOfLines={1}>
                {selected.addressLabel || selected.wardName} · {timeLabel}
              </Text>
              {selected.summary ? (
                <Text style={styles.previewSummary} numberOfLines={2}>
                  {selected.summary}
                </Text>
              ) : null}

              <View style={styles.previewBtnRow}>
                {onOpenAlternateRoute ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => onOpenAlternateRoute()}
                    style={[styles.previewActionBtn, styles.previewPrimaryBtn]}
                  >
                    <Ionicons name="navigate-outline" size={15} color="#FFFFFF" />
                    <Text style={styles.previewPrimaryText}>Alternate Route</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() =>
                    onReportHere({
                      wardId: selected.wardId,
                      addressLabel: selected.addressLabel || selected.wardName,
                      lat: selected.lat,
                      lng: selected.lng,
                      mapX: selected.mapX,
                      mapY: selected.mapY,
                    })
                  }
                  style={[styles.previewActionBtn, styles.previewSecondaryBtn]}
                >
                  <Ionicons name="add-circle-outline" size={15} color="#0066E8" />
                  <Text style={styles.previewSecondaryText}>Report Here</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })()
      ) : (
        <View style={styles.floatingBottomDock} pointerEvents="box-none">
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Open Alternate Route"
            activeOpacity={0.88}
            onPress={() => onOpenAlternateRoute?.()}
            style={[styles.dockBtn, styles.dockPrimaryBtn]}
          >
            <Ionicons name="navigate-outline" size={17} color="#FFFFFF" />
            <Text style={styles.dockPrimaryText}>Alternate Route</Text>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Open Incidents List (${filtered.length})`}
            activeOpacity={0.86}
            onPress={() => setScreenMode('list')}
            style={[styles.dockBtn, styles.dockSecondaryBtn]}
          >
            <Ionicons name="list-outline" size={18} color="#0F172A" />
            <Text style={styles.dockSecondaryText}>Incidents List</Text>
            <View style={styles.dockCountPill}>
              <Text style={styles.dockCountText}>{filtered.length}</Text>
            </View>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fullMapRoot: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#ECEFF4',
  },
  floatingTopWrap: {
    position: 'absolute',
    top: 12,
    left: 14,
    right: 14,
    gap: 8,
    alignItems: 'center',
  },
  floatingSearchBar: {
    width: '100%',
    height: 50,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    gap: 8,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 6,
  },
  searchMenuBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
    color: '#0F172A',
    paddingVertical: 6,
  },
  searchClearBtn: {
    padding: 4,
  },
  floatingHintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  floatingHintText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  floatingBottomDock: {
    position: 'absolute',
    bottom: 14,
    left: 14,
    right: 14,
    flexDirection: 'row',
    gap: 10,
  },
  dockBtn: {
    flex: 1,
    height: 48,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 5,
  },
  dockPrimaryBtn: {
    backgroundColor: '#0066E8',
  },
  dockPrimaryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  dockSecondaryBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.97)',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  dockSecondaryText: {
    color: '#0F172A',
    fontSize: 14,
    fontWeight: '700',
  },
  dockCountPill: {
    backgroundColor: '#EFF6FF',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  dockCountText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0066E8',
  },
  previewSheetCard: {
    position: 'absolute',
    bottom: 14,
    left: 14,
    right: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.98)',
    borderRadius: 22,
    padding: 15,
    gap: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 8,
  },
  previewTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  previewTypePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  previewTypeText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  previewBadgeGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexWrap: 'wrap',
  },
  previewCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
    lineHeight: 21,
  },
  previewMeta: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#64748B',
  },
  previewSummary: {
    fontSize: 12.5,
    color: '#334155',
    lineHeight: 17.5,
  },
  previewBtnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  previewActionBtn: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  previewPrimaryBtn: {
    backgroundColor: '#0066E8',
  },
  previewPrimaryText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  previewSecondaryBtn: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  previewSecondaryText: {
    color: '#0066E8',
    fontSize: 13.5,
    fontWeight: '700',
  },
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
  filterBadgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  filterBadgeBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  listRef: {
    fontSize: 11.5,
    fontWeight: '800',
    color: CITIZEN_PALETTE.cyan,
  },
  listTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
  },
});
