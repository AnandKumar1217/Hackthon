import React, { useEffect, useMemo, useState } from 'react';
import { Image, Platform, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SvgXml } from 'react-native-svg';
import type { FloodGuardStoreSnapshot, LanguageCode } from '@floodguard/shared';
import { citizenClient } from '../services/client';
import { TRANSLATIONS } from '../i18n/translations';
import {
  CITIZEN_PALETTE,
  DemoMapCard,
  GlassCard,
  SeverityPill,
  SkyBackdrop,
  StatusPill,
} from '../components/CitizenUI';
import {
  openDeviceLocationSettings,
  requestRealDeviceLocation,
  type ActiveCitizenLocation,
} from '../utils/deviceLocation';
import { useAndroidBackHandler } from '../utils/androidBack';
import { callEmergencyNumber } from '../utils/emergencyDial';
import {
  buildConsolidatedRoadAdvisories,
  type ConsolidatedRoadAdvisory,
} from '../utils/roadAdvisories';
import { INCIDENT_SYMBOL_SPECS } from '../utils/incidentSymbols';

function decodeSvgDataUri(uri: string): string | null {
  try {
    if (uri.startsWith('data:image/svg+xml;base64,')) {
      const b64 = uri.slice('data:image/svg+xml;base64,'.length);
      if (typeof atob === 'function') {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new TextDecoder().decode(bytes);
      }
    } else if (uri.startsWith('data:image/svg+xml;utf8,')) {
      return decodeURIComponent(uri.slice('data:image/svg+xml;utf8,'.length));
    } else if (uri.startsWith('data:image/svg+xml,')) {
      return decodeURIComponent(uri.slice('data:image/svg+xml,'.length));
    }
  } catch {
    return null;
  }
  return null;
}

function AdvisoryPlacePhoto({ uri, size = 88 }: { uri: string; size?: number }) {
  if (Platform.OS !== 'web' && uri.startsWith('data:image/svg+xml')) {
    const xml = decodeSvgDataUri(uri);
    if (xml) {
      return (
        <View style={[styles.advisoryThumbWrap, { width: size, height: size }]}>
          <SvgXml xml={xml} width={size} height={size} />
        </View>
      );
    }
  }
  return (
    <View style={[styles.advisoryThumbWrap, { width: size, height: size }]}>
      <Image source={{ uri }} style={styles.advisoryPhotoImg} resizeMode="cover" />
    </View>
  );
}

function getWeatherIcon(kind?: string): {
  name: keyof typeof Ionicons.glyphMap;
  tint: string;
  bg: string;
} {
  switch (kind) {
    case 'clear':
      return { name: 'sunny', tint: '#D97706', bg: '#FEF3C7' };
    case 'clear_night':
      return { name: 'moon', tint: '#1D4ED8', bg: '#DBEAFE' };
    case 'partly_cloudy':
      return { name: 'partly-sunny', tint: '#0284C7', bg: '#E0F2FE' };
    case 'rain':
      return { name: 'rainy', tint: '#0066E8', bg: '#DBEAFE' };
    case 'storm':
      return { name: 'thunderstorm', tint: '#4338CA', bg: '#E0E7FF' };
    case 'fog':
      return { name: 'cloudy-outline', tint: '#475569', bg: '#F1F5F9' };
    default:
      return { name: 'cloudy', tint: '#0284C7', bg: '#E0F2FE' };
  }
}

export function HomeScreen({
  store,
  language,
  activeLocation,
  onUpdateLocation,
  onOpenReportFlow,
  onOpenMap,
  onOpenAlternateRoute,
  onOpenAlerts,
  onOpenIncidentOnMap,
  onOpenReportDetail,
}: {
  store: FloodGuardStoreSnapshot;
  language: LanguageCode;
  activeLocation?: ActiveCitizenLocation | null;
  onUpdateLocation?: (loc: ActiveCitizenLocation) => void;
  onOpenReportFlow: () => void;
  onOpenMap: () => void;
  onOpenAlternateRoute?: () => void;
  onOpenAlerts: () => void;
  onOpenIncidentOnMap: (incidentId: string) => void;
  onOpenReportDetail: (reportId: string) => void;
}) {
  const t = TRANSLATIONS[language];
  const citizen =
    store.citizens.find((c) => c.id === store.currentCitizenId) ?? store.citizens[0];
  const [selectedWardId, setSelectedWardId] = useState<string>(
    activeLocation?.wardId ?? citizen?.wardId ?? 'ward-151'
  );
  const [customAreaLabel, setCustomAreaLabel] = useState<string | null>(
    activeLocation?.label ?? null
  );
  const [deviceCoords, setDeviceCoords] = useState<{ lat: number; lng: number } | null>(
    activeLocation ? { lat: activeLocation.lat, lng: activeLocation.lng } : null
  );
  const [gpsAccuracy, setGpsAccuracy] = useState<number | undefined>(
    activeLocation?.accuracyMeters
  );
  const [locationLocked, setLocationLocked] = useState<boolean>(Boolean(activeLocation));
  const [gpsRequesting, setGpsRequesting] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [gpsNeedSettings, setGpsNeedSettings] = useState(false);
  const [refreshingHome, setRefreshingHome] = useState(false);
  const [showAdvisoriesView, setShowAdvisoriesView] = useState(false);
  const [advisoryFilter, setAdvisoryFilter] = useState<'all' | 'active' | 'cleared'>('all');
  const [expandedAdvisoryKey, setExpandedAdvisoryKey] = useState<string | null>(null);
  const [advisoryMediaUrls, setAdvisoryMediaUrls] = useState<Record<string, string>>({});
  const [mapZoom, setMapZoom] = useState(1);
  const [mapInteracting, setMapInteracting] = useState(false);

  const consolidatedAdvisories = useMemo(
    () => buildConsolidatedRoadAdvisories(store.incidents, store.reports),
    [store.incidents, store.reports],
  );

  useEffect(() => {
    if (!showAdvisoriesView) return;
    let active = true;
    for (const item of consolidatedAdvisories) {
      const rawUrl = item.primaryPhoto?.url || item.primaryPhoto?.thumbnailUrl;
      if (rawUrl && rawUrl.includes('/api/v1/media/') && !rawUrl.includes('sig=')) {
        const mediaId = rawUrl.split('/api/v1/media/')[1]?.split('?')[0];
        if (mediaId && !advisoryMediaUrls[item.primaryPhoto!.id]) {
          void citizenClient
            .getSignedMediaUrl(mediaId)
            .then((signed) => {
              if (active && signed && item.primaryPhoto) {
                setAdvisoryMediaUrls((prev) => ({
                  ...prev,
                  [item.primaryPhoto!.id]: signed,
                }));
              }
            })
            .catch(() => {});
        }
      }
    }
    return () => {
      active = false;
    };
  }, [showAdvisoriesView, consolidatedAdvisories]);

  useAndroidBackHandler(() => {
    if (showAdvisoriesView) {
      setShowAdvisoriesView(false);
      return true;
    }
    return false;
  });

  useEffect(() => {
    if (activeLocation) {
      setCustomAreaLabel(activeLocation.label);
      setDeviceCoords({ lat: activeLocation.lat, lng: activeLocation.lng });
      setGpsAccuracy(activeLocation.accuracyMeters);
      setLocationLocked(true);
      if (activeLocation.wardId) setSelectedWardId(activeLocation.wardId);
    }
  }, [activeLocation]);

  const homeWard = store.wards.find((w) => w.id === selectedWardId) ?? store.wards[1] ?? store.wards[0];

  const unreadAlerts = store.notifications.filter(
    (n) => (n.recipientScope === 'citizen' || n.recipientScope === 'all') && !n.read,
  );
  const forecastAlerts = store.notifications.filter((n) => n.isForecastAdvisory);
  const verifiedIncidents = store.incidents.filter(
    (i) => i.status === 'verified' || i.status === 'assigned' || i.status === 'in_progress',
  );
  const unverifiedIncidents = store.incidents.filter(
    (i) => i.status === 'unverified' || i.status === 'acknowledged',
  );
  const activeMapIncidents = store.incidents.filter(
    (i) => i.status !== 'resolved' && i.status !== 'closed' && i.status !== 'rejected',
  );
  const myReports = citizen
    ? store.reports.filter((r) => r.citizenId === citizen.id)
    : [];

  const [localWeather, setLocalWeather] = useState<any>(null);
  const [weatherLoading, setWeatherLoading] = useState<boolean>(false);
  const [roadAdvisory, setRoadAdvisory] = useState<any>(null);

  const targetLat = deviceCoords?.lat ?? homeWard?.centerLat ?? 12.9352;
  const targetLng = deviceCoords?.lng ?? homeWard?.centerLng ?? 77.6245;

  useEffect(() => {
    let active = true;
    setWeatherLoading(true);
    if (citizenClient.getLocalWeather) {
      void citizenClient
        .getLocalWeather(targetLat, targetLng)
        .then((data) => {
          if (active) setLocalWeather(data);
        })
        .catch(() => { })
        .finally(() => {
          if (active) setWeatherLoading(false);
        });
    } else {
      void citizenClient
        .getCurrentWeather()
        .then((data) => {
          if (active) setLocalWeather(data);
        })
        .catch(() => { })
        .finally(() => {
          if (active) setWeatherLoading(false);
        });
    }
    if (citizenClient.getRoadSafetyAdvisory) {
      void citizenClient
        .getRoadSafetyAdvisory(targetLat, targetLng)
        .then((res) => {
          if (active) setRoadAdvisory(res);
        })
        .catch(() => { });
    }
    return () => {
      active = false;
    };
  }, [store.lastUpdatedAt, targetLat, targetLng]);

  const handleEnableDeviceGps = async () => {
    setGpsError('');
    setGpsNeedSettings(false);
    setGpsRequesting(true);
    const res = await requestRealDeviceLocation(store.wards);
    setGpsRequesting(false);
    if (res.ok !== true) {
      setGpsError(res.message);
      setGpsNeedSettings(res.reason === 'denied' && res.canAskAgain === false);
      return;
    }
    setDeviceCoords({ lat: res.lat, lng: res.lng });
    setCustomAreaLabel(res.areaLabel);
    setGpsAccuracy(res.accuracyMeters);
    setLocationLocked(true);
    if (res.matchedWard?.id && res.withinBengaluru) {
      setSelectedWardId(res.matchedWard.id);
      if (citizenClient.isAuthenticated()) {
        void citizenClient.updateCurrentCitizen({ wardId: res.matchedWard.id }).catch(() => { });
      }
    }
    onUpdateLocation?.({
      label: res.areaLabel,
      wardId: res.withinBengaluru ? res.matchedWard?.id : undefined,
      lat: res.lat,
      lng: res.lng,
      accuracyMeters: res.accuracyMeters,
      source: 'gps',
      updatedAt: new Date().toISOString(),
    });
  };

  const handleHomeRefresh = async () => {
    setRefreshingHome(true);
    try {
      await Promise.all([handleEnableDeviceGps(), citizenClient.refresh()]);
    } finally {
      setRefreshingHome(false);
    }
  };

  const areaSubtitle =
    customAreaLabel ||
    (localWeather?.location_name
      ? `${localWeather.location_name}`
      : homeWard
        ? `${homeWard.name.split('/')[0].trim()}, Bengaluru`
        : 'Waiting for device GPS');
  const weatherVisual = getWeatherIcon(localWeather?.condition_kind);
  const tempDisplay =
    typeof localWeather?.temperature_c === 'number'
      ? `${Math.round(localWeather.temperature_c)}°C`
      : weatherLoading
        ? '...'
        : '--°C';
  const rainDisplay =
    typeof localWeather?.rain_mm === 'number'
      ? `${localWeather.rain_mm} mm`
      : typeof localWeather?.precipitation_mm === 'number'
        ? `${localWeather.precipitation_mm} mm`
        : '0 mm';
  const humidityDisplay =
    typeof localWeather?.humidity_pct === 'number'
      ? `${Math.round(localWeather.humidity_pct)}%`
      : '--';
  const windDisplay =
    typeof localWeather?.wind_speed_kmh === 'number'
      ? `${Math.round(localWeather.wind_speed_kmh)} km/h`
      : '--';

  /* -------------------- C16: Road Advisories Subview -------------------- */
  if (showAdvisoriesView) {
    const activeCount = consolidatedAdvisories.filter((a) => !a.isCleared).length;
    const clearedCount = consolidatedAdvisories.filter((a) => a.isCleared).length;
    const shownAdvisories = consolidatedAdvisories.filter((a) =>
      advisoryFilter === 'active'
        ? !a.isCleared
        : advisoryFilter === 'cleared'
          ? a.isCleared
          : true,
    );

    const getTypeIcon = (kind: ConsolidatedRoadAdvisory['symbolKind']): keyof typeof Ionicons.glyphMap => {
      switch (kind) {
        case 'accident':
          return 'car';
        case 'underpass':
          return 'swap-vertical';
        case 'drain_overflow':
          return 'rainy';
        case 'basement':
          return 'home';
        case 'tree_hazard':
          return 'warning';
        default:
          return 'water';
      }
    };

    return (
      <SkyBackdrop showWave={false}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.advisoryHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.pageTitle}>Road advisories</Text>
              <Text style={styles.pageSub}>
                {activeCount} road(s) to avoid · {clearedCount} cleared
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Back to Home"
              onPress={() => setShowAdvisoriesView(false)}
              style={styles.advisoryBackPill}
            >
              <Ionicons name="arrow-back" size={16} color={CITIZEN_PALETTE.navy} />
              <Text style={styles.advisoryBackText}>Home</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.advisoryFilterRow}>
            {(
              [
                { id: 'all', label: `All (${consolidatedAdvisories.length})` },
                { id: 'active', label: `Avoid (${activeCount})` },
                { id: 'cleared', label: `Cleared (${clearedCount})` },
              ] as const
            ).map((tab) => {
              const active = advisoryFilter === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setAdvisoryFilter(tab.id)}
                  style={[styles.advisoryChip, active && styles.advisoryChipActive]}
                >
                  <Text style={[styles.advisoryChipText, active && { color: '#FFFFFF' }]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {shownAdvisories.length === 0 ? (
            <GlassCard style={{ alignItems: 'center', paddingVertical: 24, gap: 6 }}>
              <Ionicons name="checkmark-circle-outline" size={28} color="#059669" />
              <Text style={{ fontSize: 15, fontWeight: '800', color: CITIZEN_PALETTE.navy }}>
                No matching road advisories
              </Text>
              <Text style={{ fontSize: 12.5, color: CITIZEN_PALETTE.textMuted, textAlign: 'center' }}>
                Try switching filters above or check the Flood Map for live reports.
              </Text>
            </GlassCard>
          ) : (
            shownAdvisories.map((item) => {
              const photoId = item.primaryPhoto?.id;
              const rawPhotoUrl = item.primaryPhoto?.url || item.primaryPhoto?.thumbnailUrl;
              const resolvedPhotoUrl =
                (photoId ? advisoryMediaUrls[photoId] : undefined) || rawPhotoUrl;
              const symColor = INCIDENT_SYMBOL_SPECS[item.symbolKind]?.color ?? '#0284C7';
              const isExpanded = expandedAdvisoryKey === item.key;
              const dateText = (() => {
                const d = new Date(item.updatedAt);
                if (Number.isNaN(d.getTime())) return 'Today';
                return d.toLocaleDateString('en-GB');
              })();

              return (
                <TouchableOpacity
                  key={item.key}
                  accessibilityRole="button"
                  activeOpacity={0.9}
                  onPress={() =>
                    setExpandedAdvisoryKey((prev) => (prev === item.key ? null : item.key))
                  }
                  style={styles.advisoryHorizontalCard}
                >
                  <View style={styles.advisoryHorizontalRow}>
                    {/* Left Rounded-Square Consolidated Photo Thumbnail */}
                    {resolvedPhotoUrl ? (
                      <AdvisoryPlacePhoto uri={resolvedPhotoUrl} size={88} />
                    ) : (
                      <View
                        style={[
                          styles.advisoryThumbPlaceholder,
                          { backgroundColor: item.isCleared ? '#ECFDF5' : `${symColor}18` },
                        ]}
                      >
                        <Ionicons
                          name={item.isCleared ? 'checkmark-circle' : getTypeIcon(item.symbolKind)}
                          size={30}
                          color={item.isCleared ? '#059669' : symColor}
                        />
                      </View>
                    )}

                    {/* Right Vertically Centered Clean Text Stack */}
                    <View style={styles.advisoryRightBody}>
                      <Text style={styles.advisoryCardTitle} numberOfLines={1}>
                        {item.placeTitle}
                      </Text>
                      <Text style={styles.advisoryCardMeta} numberOfLines={1}>
                        {dateText} · {item.wardName} · {item.typeLabel}
                      </Text>
                      <View style={styles.advisoryStatusLine}>
                        <View
                          style={[
                            styles.advisoryStatusDot,
                            { backgroundColor: item.isCleared ? '#059669' : item.dangerColor },
                          ]}
                        />
                        <Text
                          style={[
                            styles.advisoryAvoidText,
                            { color: item.isCleared ? '#047857' : item.dangerColor },
                          ]}
                          numberOfLines={2}
                        >
                          {item.avoidPrompt}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {isExpanded && (
                    <View style={styles.advisoryExpandedBox}>
                      <View style={styles.advisoryExpandedHeader}>
                        <View style={[styles.dangerPill, { backgroundColor: item.dangerBg }]}>
                          <Text style={[styles.dangerPillText, { color: item.dangerColor }]}>
                            {item.dangerBadgeLabel}
                          </Text>
                        </View>
                        {item.photoCount > 1 || item.reportCount > 1 ? (
                          <Text style={styles.advisoryConsolidatedNote}>
                            {item.photoCount > 1
                              ? `1 consolidated photo · ${item.photoCount} uploads`
                              : `${item.reportCount} citizen reports`}
                          </Text>
                        ) : null}
                      </View>

                      <Text style={styles.avoidDetailText}>{item.detailText}</Text>

                      <View style={styles.advisoryActionRow}>
                        <TouchableOpacity
                          accessibilityRole="button"
                          onPress={() => {
                            setShowAdvisoriesView(false);
                            onOpenIncidentOnMap(item.primaryIncidentId);
                          }}
                          style={styles.advisoryActionBtn}
                        >
                          <Ionicons name="map-outline" size={14} color="#0066E8" />
                          <Text style={styles.advisoryActionText}>View on Map</Text>
                        </TouchableOpacity>

                        {!item.isCleared && onOpenAlternateRoute ? (
                          <TouchableOpacity
                            accessibilityRole="button"
                            onPress={() => {
                              setShowAdvisoriesView(false);
                              onOpenAlternateRoute();
                            }}
                            style={[styles.advisoryActionBtn, styles.advisoryRouteBtn]}
                          >
                            <Ionicons name="navigate-outline" size={14} color="#FFFFFF" />
                            <Text style={[styles.advisoryActionText, { color: '#FFFFFF' }]}>
                              Alternate Route
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })
          )}

          <Text style={styles.helperCaption}>
            {roadAdvisory?.missing_data_disclaimer ??
              'Road conditions update dynamically as field crews inspect and clear incidents. Unobserved roads are not certified safe.'}
          </Text>
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C10: Nearby Conditions Home -------------------- */
  return (
    <SkyBackdrop showWave={false}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        scrollEnabled={!mapInteracting}
        refreshControl={
          <RefreshControl
            refreshing={refreshingHome}
            onRefresh={() => void handleHomeRefresh()}
            tintColor="#0066E8"
            colors={['#0066E8']}
          />
        }
      >
        <View style={styles.titleRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.pageTitle}>Home</Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Refresh device location (${areaSubtitle})`}
              onPress={() => void handleHomeRefresh()}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 }}
            >
              <Ionicons name="locate" size={13} color={locationLocked ? '#059669' : CITIZEN_PALETTE.blue} />
              <Text style={styles.pageSub} numberOfLines={1}>{areaSubtitle}</Text>
              <Ionicons name="refresh" size={12} color={CITIZEN_PALETTE.blue} />
            </TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TouchableOpacity
              style={styles.sosChip}
              accessibilityRole="button"
              accessibilityLabel="Call Emergency Helpline 112"
              activeOpacity={0.78}
              onPress={() => void callEmergencyNumber('112')}
            >
              <Ionicons name="call" size={13} color="#DC2626" />
              <Text style={styles.sosChipText}>112</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Open alerts (${unreadAlerts.length} unread)`}
              onPress={onOpenAlerts}
              style={styles.alertMiniPill}
            >
              <Ionicons name="notifications-outline" size={16} color={CITIZEN_PALETTE.blue} />
              {unreadAlerts.length > 0 && (
                <Text style={styles.alertMiniCount}>{unreadAlerts.length}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Compact Weather & Live GPS Pill Banner */}
        <View style={styles.weatherHeroCard}>
          <View style={styles.weatherCompactRow}>
            <View style={[styles.weatherOrb, { backgroundColor: weatherVisual.bg }]}>
              <Ionicons name={weatherVisual.name} size={23} color={weatherVisual.tint} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                <Text style={styles.weatherTempBig}>{tempDisplay}</Text>
                <Text style={styles.weatherCondTitle} numberOfLines={1}>
                  {localWeather?.condition_label || (weatherLoading ? 'Loading...' : 'Weather')}
                </Text>
              </View>
              <Text style={styles.weatherMetricsLine} numberOfLines={1}>
                Rain {rainDisplay} · Humidity {humidityDisplay} · Wind {windDisplay}
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Update real device location"
              onPress={() => void handleEnableDeviceGps()}
              style={[styles.enableGpsChip, locationLocked && styles.enableGpsChipLive]}
              activeOpacity={0.85}
            >
              <Ionicons
                name={gpsRequesting ? 'sync' : locationLocked ? 'navigate' : 'locate'}
                size={12}
                color={locationLocked ? '#047857' : '#FFFFFF'}
              />
              <Text style={[styles.enableGpsChipText, locationLocked && { color: '#047857' }]}>
                {gpsRequesting
                  ? 'GPS...'
                  : locationLocked
                    ? gpsAccuracy ? `GPS ±${gpsAccuracy}m` : 'Live GPS'
                    : 'Allow GPS'}
              </Text>
            </TouchableOpacity>
          </View>

          {gpsError ? (
            <View style={styles.gpsInlineWarn} accessibilityRole="alert">
              <Ionicons name="alert-circle-outline" size={13} color="#B45309" />
              <Text style={styles.gpsInlineWarnText} numberOfLines={2}>{gpsError}</Text>
              {gpsNeedSettings ? (
                <TouchableOpacity onPress={() => void openDeviceLocationSettings()}>
                  <Text style={styles.gpsSettingsLink}>Settings</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* Light Interactive Map */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.aroundHeading}>Around you</Text>
          <Text style={styles.sectionCountBadge}>
            {verifiedIncidents.length} verified · {unverifiedIncidents.length} pending
          </Text>
        </View>

        <DemoMapCard
          incidents={activeMapIncidents}
          wards={store.wards}
          hotspots={store.hotspots}
          showHistorical
          rainfallMmHr={
            typeof localWeather?.rain_mm === 'number'
              ? localWeather.rain_mm
              : typeof localWeather?.precipitation_mm === 'number'
                ? localWeather.precipitation_mm
                : 0
          }
          userLocation={
            deviceCoords
              ? {
                  lat: deviceCoords.lat,
                  lng: deviceCoords.lng,
                  label: customAreaLabel || undefined,
                  accuracyMeters: gpsAccuracy,
                }
              : null
          }
          focusWard={homeWard}
          zoom={mapZoom}
          onZoomIn={() => setMapZoom((z) => Math.min(2.4, +(z + 0.5).toFixed(2)))}
          onZoomOut={() => setMapZoom((z) => Math.max(0.25, +(z - 0.5).toFixed(2)))}
          onSelectIncident={(incId) => onOpenIncidentOnMap(incId)}
          onMapTouchStateChange={setMapInteracting}
          height={210}
        />

        {/* Clean 2-Card Quick Tools */}
        <View style={styles.quickCardsRow}>
          {onOpenAlternateRoute ? (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={onOpenAlternateRoute}
              style={styles.quickToolCard}
              activeOpacity={0.84}
            >
              <View style={[styles.quickToolIcon, { backgroundColor: '#E0F2FE' }]}>
                <Ionicons name="navigate-outline" size={18} color="#0284C7" />
              </View>
              <Text style={styles.quickToolTitle}>Alternate Route</Text>
              <Text style={styles.quickToolSub} numberOfLines={1}>Avoid flood zones</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => setShowAdvisoriesView(true)}
            style={styles.quickToolCard}
            activeOpacity={0.84}
          >
            <View style={[styles.quickToolIcon, { backgroundColor: '#FEF3C7' }]}>
              <Ionicons name="warning-outline" size={18} color="#D97706" />
            </View>
            <Text style={styles.quickToolTitle}>Road Advisories</Text>
            <Text style={styles.quickToolSub} numberOfLines={1}>Affected corridors</Text>
          </TouchableOpacity>
        </View>

        {myReports.length > 0 && (
          <GlassCard style={{ gap: 6, paddingVertical: 12 }}>
            <Text style={styles.secHeading}>{t.recentUpdatesTitle}</Text>
            {myReports.slice(0, 2).map((rep) => (
              <TouchableOpacity
                key={rep.id}
                accessibilityRole="button"
                style={styles.miniReportRow}
                onPress={() => onOpenReportDetail(rep.id)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.miniReportRef}>{rep.referenceCode || rep.id}</Text>
                  <Text style={styles.miniReportTitle} numberOfLines={1}>
                    {rep.title}
                  </Text>
                </View>
                <StatusPill status={rep.status} />
              </TouchableOpacity>
            ))}
          </GlassCard>
        )}

        {verifiedIncidents.length > 0 && (
          <GlassCard style={{ gap: 6, paddingVertical: 12 }}>
            <Text style={styles.secHeading}>{t.confirmedTitle}</Text>
            {verifiedIncidents.slice(0, 2).map((inc) => (
              <TouchableOpacity
                key={inc.id}
                accessibilityRole="button"
                style={styles.miniReportRow}
                onPress={() => onOpenIncidentOnMap(inc.id)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.miniReportTitle} numberOfLines={1}>
                    {inc.title}
                  </Text>
                  <Text style={{ fontSize: 11.5, color: CITIZEN_PALETTE.textMuted }}>
                    {inc.wardName}
                  </Text>
                </View>
                <SeverityPill severity={inc.severity} />
              </TouchableOpacity>
            ))}
          </GlassCard>
        )}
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
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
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
    fontWeight: '500',
  },
  alertMiniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  sosChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  sosChipText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#DC2626',
  },
  eyebrowText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.6,
    marginBottom: 2,
  },
  weatherHeroCard: {
    borderRadius: 18,
    backgroundColor: '#F0F7FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    paddingHorizontal: 13,
    paddingVertical: 10,
    gap: 8,
    shadowColor: '#0284C7',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  weatherCompactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  enableGpsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0066E8',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  enableGpsChipLive: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  enableGpsChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  weatherOrb: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
  },
  weatherTempBig: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.5,
  },
  weatherCondTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E3A8A',
    flex: 1,
  },
  weatherMetricsLine: {
    fontSize: 11.5,
    color: '#475569',
    fontWeight: '600',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  sectionCountBadge: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#64748B',
  },
  quickCardsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  quickToolCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: CITIZEN_PALETTE.cardBorder,
    padding: 12,
    gap: 6,
  },
  quickToolIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickToolTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
  },
  quickToolSub: {
    fontSize: 11.5,
    color: CITIZEN_PALETTE.textMuted,
    fontWeight: '500',
  },
  gpsInlineWarn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  gpsInlineWarnText: {
    flex: 1,
    fontSize: 11.5,
    color: '#92400E',
    fontWeight: '600',
  },
  gpsSettingsLink: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0066E8',
    paddingHorizontal: 6,
  },
  aroundHeading: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: 2,
  },
  alertMiniCount: {
    fontSize: 12,
    fontWeight: '800',
    color: '#DC2626',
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
  helplineStrip: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  helplineText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#991B1B',
  },
  secHeading: {
    fontSize: 14.5,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
  },
  weatherChip: {
    backgroundColor: '#EBF4FF',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  weatherChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: CITIZEN_PALETTE.blue,
  },
  weatherMeta: {
    fontSize: 11,
    color: '#64748B',
  },
  weatherBody: {
    fontSize: 12.5,
    color: '#36557D',
    lineHeight: 18,
  },
  miniReportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: CITIZEN_PALETTE.divider,
  },
  miniReportRef: {
    fontSize: 11,
    fontWeight: '800',
    color: CITIZEN_PALETTE.blue,
  },
  miniReportTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
  },
  helperCaption: {
    fontSize: 12,
    color: CITIZEN_PALETTE.textMuted,
    lineHeight: 17,
  },
  advisoryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  advisoryBackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  advisoryBackText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
  },
  advisoryFilterRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  advisoryChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  advisoryChipActive: {
    backgroundColor: '#0066E8',
    borderColor: '#0066E8',
  },
  advisoryChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
  },
  advisoryHorizontalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E8EDF5',
    shadowColor: '#4F46E5',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 4,
    gap: 10,
  },
  advisoryHorizontalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  advisoryThumbWrap: {
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#EFF6FF',
  },
  advisoryThumbPlaceholder: {
    width: 88,
    height: 88,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  advisoryPhotoImg: {
    width: '100%',
    height: '100%',
  },
  advisoryRightBody: {
    flex: 1,
    justifyContent: 'center',
    gap: 4,
    paddingRight: 4,
  },
  advisoryCardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  advisoryCardMeta: {
    fontSize: 13,
    fontWeight: '500',
    color: '#64748B',
  },
  advisoryStatusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  advisoryStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  advisoryAvoidText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
  },
  advisoryExpandedBox: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
    gap: 8,
  },
  advisoryExpandedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  advisoryConsolidatedNote: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748B',
  },
  dangerPill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  dangerPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  avoidDetailText: {
    fontSize: 12.5,
    color: '#334155',
    lineHeight: 18,
  },
  advisoryActionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  advisoryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  advisoryRouteBtn: {
    backgroundColor: '#0066E8',
    borderColor: '#0066E8',
  },
  advisoryActionText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0066E8',
  },
});
