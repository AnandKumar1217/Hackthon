import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { AlternateRouteResponse, FloodGuardStoreSnapshot } from '@floodguard/shared';
import { citizenClient } from '../services/client';
import { useAndroidBackHandler } from '../utils/androidBack';
import { distanceMeters } from '../utils/mapFocus';
import type { ActiveCitizenLocation } from '../utils/deviceLocation';
import {
  BENGALURU_PLACES,
  buildGoogleMapsAlternateUrl,
  computeFloodBypassWaypoints,
  extractTurnByTurnSteps,
  filterLocalSuggestions,
  reverseGeocodePoint,
  searchPlaceSuggestions,
  type RouteSearchSuggestion,
} from '../utils/routeNavigation';
import { AlternateRouteMap } from '../components/AlternateRouteMap';
import type { RoutePoint } from '../components/AlternateRouteMap.types';

const ROUTE_CAUTION_LABEL =
  'Avoids reported flood areas. Check road conditions before travelling.';

function formatDistance(meters: number | null | undefined): string {
  if (meters == null || Number.isNaN(meters)) return '—';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters)} m`;
}

function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || Number.isNaN(seconds)) return '—';
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}h ${m}m`;
  }
  return `${mins} min`;
}

function maneuverIcon(instruction: string): keyof typeof Ionicons.glyphMap {
  const s = instruction.toLowerCase();
  if (s.includes('left')) return 'arrow-back';
  if (s.includes('right')) return 'arrow-forward';
  if (s.includes('u-turn')) return 'refresh';
  if (s.includes('roundabout')) return 'sync';
  if (s.includes('arrive') || s.includes('destination')) return 'flag';
  return 'arrow-up';
}

export function AlternateRouteScreen({
  store,
  activeLocation,
  onBack,
}: {
  store: FloodGuardStoreSnapshot;
  activeLocation?: ActiveCitizenLocation | null;
  onBack: () => void;
}) {
  const startOptions: RoutePoint[] = useMemo(
    () =>
      activeLocation
        ? [
            {
              label: `My Location (${activeLocation.label})`,
              lat: activeLocation.lat,
              lng: activeLocation.lng,
            },
            ...BENGALURU_PLACES.slice(0, 6).map((p) => ({
              label: p.label,
              lat: p.lat,
              lng: p.lng,
            })),
          ]
        : BENGALURU_PLACES.slice(0, 6).map((p) => ({
            label: p.label,
            lat: p.lat,
            lng: p.lng,
          })),
    [activeLocation?.lat, activeLocation?.lng, activeLocation?.label],
  );

  const [startIdx, setStartIdx] = useState(0);
  const start = startOptions[startIdx % startOptions.length];

  // Destination starts EMPTY as requested
  const [destination, setDestination] = useState<RoutePoint | null>(null);
  const [destQuery, setDestQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<RouteSearchSuggestion[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);

  const [loading, setLoading] = useState(false);
  const [avoidZonesGeoJson, setAvoidZonesGeoJson] = useState<any | null>(null);
  const [routeResult, setRouteResult] = useState<AlternateRouteResponse | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [isNavigating, setIsNavigating] = useState(false);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [showAllSteps, setShowAllSteps] = useState(false);
  const [, setMapInteracting] = useState(false);

  const wardSuggestions: RouteSearchSuggestion[] = useMemo(
    () =>
      store.wards.map((w) => ({
        id: `ward-${w.id}`,
        label: w.name.split('/')[0].trim(),
        subtitle: `Ward · Bengaluru (${w.zone})`,
        lat: w.centerLat,
        lng: w.centerLng,
        source: 'ward' as const,
      })),
    [store.wards],
  );

  const activeFloodPoints = useMemo(() => {
    const features = avoidZonesGeoJson?.features ?? [];
    if (features.length > 0) {
      const fromGeo: Array<{ id: string; title: string; lat: number; lng: number }> = [];
      for (const [idx, feat] of features.entries()) {
        const ring = feat?.geometry?.coordinates?.[0];
        if (!Array.isArray(ring) || ring.length < 3) continue;
        const lat = ring.reduce((acc: number, pt: number[]) => acc + Number(pt[1]), 0) / ring.length;
        const lng = ring.reduce((acc: number, pt: number[]) => acc + Number(pt[0]), 0) / ring.length;
        fromGeo.push({
          id: String(feat?.properties?.incident_id || `zone-${idx}`),
          title: String(feat?.properties?.title || 'Reported Flood Area'),
          lat,
          lng,
        });
      }
      if (fromGeo.length > 0) return fromGeo;
    }
    return store.incidents
      .filter((i) => !['resolved', 'closed', 'rejected'].includes(i.status))
      .map((i) => ({ id: i.id, title: i.title, lat: i.lat, lng: i.lng }));
  }, [avoidZonesGeoJson, store.incidents]);

  useAndroidBackHandler(() => {
    if (isNavigating) {
      setIsNavigating(false);
      return true;
    }
    if (showAllSteps) {
      setShowAllSteps(false);
      return true;
    }
    if (searchFocused && destQuery.trim().length >= 3) {
      setSearchFocused(false);
      Keyboard.dismiss();
      return true;
    }
    if (destination) {
      setDestination(null);
      setDestQuery('');
      setRouteResult(null);
      setRequestError(null);
      return true;
    }
    onBack();
    return true;
  });

  useEffect(() => {
    let active = true;
    if (citizenClient.getFloodAvoidZones) {
      void citizenClient
        .getFloodAvoidZones()
        .then((res) => {
          if (active && res?.avoid_zones_geojson) {
            setAvoidZonesGeoJson(res.avoid_zones_geojson);
          }
        })
        .catch(() => {
          // Will refresh when requesting route
        });
    }
    return () => {
      active = false;
    };
  }, [store.lastUpdatedAt, store.incidents.length]);

  // 3+ character autocomplete suggestions with instant local matches + live OSM Photon fetch
  const searchAbortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    const trimmed = destQuery.trim();
    if (!searchFocused || trimmed.length < 3) {
      setSuggestions([]);
      setSearchingPlaces(false);
      return;
    }

    const immediate = filterLocalSuggestions(trimmed, wardSuggestions);
    setSuggestions(immediate);
    setSearchingPlaces(true);

    const timer = setTimeout(() => {
      searchAbortRef.current?.abort();
      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;
      void searchPlaceSuggestions(
        trimmed,
        { lat: start.lat, lng: start.lng },
        wardSuggestions,
        ctrl.signal,
      )
        .then((results) => {
          if (!ctrl.signal.aborted) {
            setSuggestions(results);
            setSearchingPlaces(false);
          }
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setSearchingPlaces(false);
        });
    }, 260);

    return () => {
      clearTimeout(timer);
      searchAbortRef.current?.abort();
    };
  }, [destQuery, searchFocused, start.lat, start.lng, wardSuggestions]);

  const runAlternateRouteCheck = useCallback(
    async (originPt: RoutePoint, destPt: RoutePoint) => {
      setLoading(true);
      setRequestError(null);
      setRouteResult(null);
      setIsNavigating(false);
      setActiveStepIdx(0);
      setShowAllSteps(false);

      try {
        if (!citizenClient.getAlternateRoute) {
          setRequestError(
            'In-app routing unavailable. Open Google Maps below to bypass reported flood areas.',
          );
          return;
        }
        const res = await citizenClient.getAlternateRoute({
          start_lat: originPt.lat,
          start_lng: originPt.lng,
          dest_lat: destPt.lat,
          dest_lng: destPt.lng,
        });
        if (res?.avoid_zones_geojson) {
          setAvoidZonesGeoJson(res.avoid_zones_geojson);
        }
        setRouteResult(res);
      } catch (err: any) {
        setRouteResult(null);
        setRequestError(
          err?.message
            ? `In-app router unreachable (${err.message}). Do not enter flooded roads.`
            : 'In-app routing service unavailable. Do not enter flooded roads.',
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const handleSelectSuggestion = (item: RouteSearchSuggestion) => {
    const nextDest: RoutePoint = { label: item.label, lat: item.lat, lng: item.lng };
    setDestination(nextDest);
    setDestQuery(item.label);
    setSearchFocused(false);
    setSuggestions([]);
    Keyboard.dismiss();
    void runAlternateRouteCheck(start, nextDest);
  };

  const handlePinDestinationOnMap = ({
    lat,
    lng,
    label,
  }: {
    lat: number;
    lng: number;
    label?: string;
  }) => {
    if (isNavigating) return;
    const initialLabel = label || `Pinned Spot (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
    const pinned: RoutePoint = {
      label: initialLabel,
      lat,
      lng,
    };
    setDestination(pinned);
    setDestQuery(initialLabel);
    setSearchFocused(false);
    setSuggestions([]);
    Keyboard.dismiss();
    void runAlternateRouteCheck(start, pinned);

    if (!label) {
      void reverseGeocodePoint(lat, lng).then((resolvedName) => {
        if (!resolvedName) return;
        setDestination((prev) =>
          prev && prev.lat === lat && prev.lng === lng
            ? { ...prev, label: resolvedName }
            : prev,
        );
        setDestQuery((prev) => (prev === initialLabel ? resolvedName : prev));
      });
    }
  };

  const handleClearDestination = () => {
    setDestination(null);
    setDestQuery('');
    setRouteResult(null);
    setRequestError(null);
    setIsNavigating(false);
    setShowAllSteps(false);
    setSearchFocused(true);
  };

  const handleCycleStart = () => {
    const nextIdx = (startIdx + 1) % startOptions.length;
    const nextStart = startOptions[nextIdx];
    setStartIdx(nextIdx);
    if (destination) {
      void runAlternateRouteCheck(nextStart, destination);
    }
  };

  const routeFound = Boolean(routeResult?.route_found);
  const steps = useMemo(
    () => (routeFound ? extractTurnByTurnSteps(routeResult?.route_geojson) : []),
    [routeFound, routeResult?.route_geojson],
  );

  const bypassPlan = useMemo(() => {
    if (!destination) return null;
    return computeFloodBypassWaypoints(
      start,
      destination,
      activeFloodPoints,
      routeFound ? routeResult?.route_geojson : null,
      150,
    );
  }, [start, destination, activeFloodPoints, routeFound, routeResult?.route_geojson]);

  const handleOpenGoogleMaps = (startTurnByTurn = false) => {
    if (!destination) return;
    const url = buildGoogleMapsAlternateUrl({
      start,
      destination,
      waypoints: bypassPlan?.bypassWaypoints ?? [],
      navigate: startTurnByTurn,
    });
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    void Linking.openURL(url).catch(() => {
      setRequestError('Could not launch Google Maps on this device.');
    });
  };

  const activeFloodCount = activeFloodPoints.length;
  const activeStep = steps[activeStepIdx] ?? steps[0];
  const bottomControlsOffset = isNavigating ? 124 : destination ? 255 : 108;

  return (
    <View style={styles.root}>
      {/* Full-Screen Google Maps-Style Canvas */}
      <AlternateRouteMap
        start={start}
        destination={destination}
        userLocation={
          activeLocation
            ? { lat: activeLocation.lat, lng: activeLocation.lng, label: activeLocation.label }
            : null
        }
        routeGeoJson={routeFound ? routeResult?.route_geojson : null}
        incidents={store.incidents.filter(
          (i) => i.status !== 'resolved' && i.status !== 'closed' && i.status !== 'rejected',
        )}
        avoidZonesGeoJson={avoidZonesGeoJson}
        fillParent
        controlsBottomOffset={bottomControlsOffset}
        activeNavigation={isNavigating}
        onSelectDestinationCoords={handlePinDestinationOnMap}
        onMapTouchStateChange={setMapInteracting}
      />

      {/* TOP HUD: Either Active Turn-by-Turn Banner OR Google Maps Route Planner Card */}
      <View style={styles.topFloatingWrap} pointerEvents="box-none">
        {isNavigating && routeFound ? (
          <View style={styles.navBannerCard}>
            <View style={styles.navBannerTop}>
              <View style={styles.navArrowBox}>
                <Ionicons
                  name={activeStep ? maneuverIcon(activeStep.instruction) : 'navigate'}
                  size={28}
                  color="#FFFFFF"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.navDistText}>
                  {activeStep ? formatDistance(activeStep.distanceMeters) : formatDistance(routeResult?.distance_meters)}
                </Text>
                <Text style={styles.navInstructionText} numberOfLines={2}>
                  {activeStep?.instruction || `Follow cyan route to ${destination?.label}`}
                </Text>
                {activeStep?.streetName ? (
                  <Text style={styles.navStreetText} numberOfLines={1}>
                    {activeStep.streetName}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={styles.navStepControls}>
              <View style={styles.navAvoidBadge}>
                <Ionicons name="shield-checkmark-outline" size={12} color="#CCFBF1" />
                <Text style={styles.navAvoidText}>
                  Skipping {activeFloodCount} Danger zone(s)
                </Text>
              </View>
              {steps.length > 1 ? (
                <View style={styles.navPagerRow}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={activeStepIdx === 0}
                    onPress={() => setActiveStepIdx((i) => Math.max(0, i - 1))}
                    style={[styles.navStepBtn, activeStepIdx === 0 && { opacity: 0.45 }]}
                  >
                    <Ionicons name="chevron-back" size={14} color="#FFFFFF" />
                  </TouchableOpacity>
                  <Text style={styles.navStepCounter}>
                    {activeStepIdx + 1}/{steps.length}
                  </Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={activeStepIdx >= steps.length - 1}
                    onPress={() => setActiveStepIdx((i) => Math.min(steps.length - 1, i + 1))}
                    style={[styles.navStepBtn, activeStepIdx >= steps.length - 1 && { opacity: 0.45 }]}
                  >
                    <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          </View>
        ) : (
          <View style={styles.plannerCard}>
            <View style={styles.plannerHeader}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Back to Flood Map"
                onPress={onBack}
                style={styles.backIconBtn}
              >
                <Ionicons name="arrow-back" size={20} color="#0F172A" />
              </TouchableOpacity>
              <Text style={styles.plannerTitle}>Alternate Route</Text>
              <View style={styles.dangerBadge}>
                <View style={styles.dangerDot} />
                <Text style={styles.dangerBadgeText}>{activeFloodCount} Danger</Text>
              </View>
            </View>

            {/* FROM & TO Rows */}
            <View style={styles.inputsStack}>
              <View style={styles.railCol}>
                <View style={styles.railStartDot} />
                <View style={styles.railDash} />
                <Ionicons name="location" size={15} color="#DC2626" />
              </View>

              <View style={{ flex: 1, gap: 7 }}>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={handleCycleStart}
                  style={styles.fromField}
                  activeOpacity={0.8}
                >
                  <Text style={styles.fromText} numberOfLines={1}>
                    {start.label}
                  </Text>
                  <Text style={styles.tapHintText}>Change</Text>
                </TouchableOpacity>

                <View style={[styles.toInputWrap, searchFocused && styles.toInputFocused]}>
                  <TextInput
                    accessibilityLabel="Search destination"
                    value={destQuery}
                    onFocus={() => setSearchFocused(true)}
                    onChangeText={(txt) => {
                      setDestQuery(txt);
                      setSearchFocused(true);
                      if (!txt.trim()) {
                        setDestination(null);
                        setRouteResult(null);
                        setRequestError(null);
                      }
                    }}
                    placeholder="Choose destination (3+ letters) or tap map"
                    placeholderTextColor="#64748B"
                    style={styles.toInput}
                    returnKeyType="search"
                  />
                  {searchingPlaces ? (
                    <ActivityIndicator size="small" color="#0066E8" />
                  ) : destQuery ? (
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel="Clear destination"
                      onPress={handleClearDestination}
                      style={styles.clearBtn}
                    >
                      <Ionicons name="close-circle" size={18} color="#94A3B8" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            </View>

            {/* 3+ Letter Autocomplete Dropdown */}
            {searchFocused && destQuery.trim().length >= 3 && (
              <View style={styles.suggestionsDropdown}>
                {suggestions.length === 0 ? (
                  <View style={styles.emptySuggestRow}>
                    <Ionicons name="pin-outline" size={15} color="#64748B" />
                    <Text style={styles.emptySuggestText}>
                      {searchingPlaces
                        ? 'Searching Bengaluru places...'
                        : 'No exact match — tap directly on the map to pin your destination'}
                    </Text>
                  </View>
                ) : (
                  <ScrollView style={{ maxHeight: 205 }} keyboardShouldPersistTaps="handled">
                    {suggestions.map((item) => {
                      const distKm = (
                        distanceMeters(start, { lat: item.lat, lng: item.lng }) / 1000
                      ).toFixed(1);
                      return (
                        <TouchableOpacity
                          key={item.id}
                          accessibilityRole="button"
                          onPress={() => handleSelectSuggestion(item)}
                          style={styles.suggestRow}
                        >
                          <View style={styles.suggestIconCircle}>
                            <Ionicons name="location-outline" size={15} color="#0066E8" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.suggestLabel} numberOfLines={1}>
                              {item.label}
                            </Text>
                            <Text style={styles.suggestSub} numberOfLines={1}>
                              {item.subtitle}
                            </Text>
                          </View>
                          <Text style={styles.suggestDist}>{distKm} km</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            )}
          </View>
        )}
      </View>

      {/* BOTTOM FLOATING SHEET */}
      <View style={styles.bottomWrap} pointerEvents="box-none">
        {!destination ? (
          <View style={styles.idleHintSheet}>
            <Ionicons name="hand-left-outline" size={18} color="#0066E8" />
            <Text style={styles.idleHintText}>
              Type 3+ letters above for place suggestions, or tap anywhere on the map to drop your destination pin.
            </Text>
          </View>
        ) : isNavigating && routeFound ? (
          <View style={styles.activeNavBottom}>
            <View style={{ flex: 1 }}>
              <Text style={styles.navEtaBig}>
                {formatDuration(routeResult?.duration_seconds)} · {formatDistance(routeResult?.distance_meters)}
              </Text>
              <Text style={styles.navEtaSub} numberOfLines={1}>
                To {destination.label} · {ROUTE_CAUTION_LABEL}
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Open in Google Maps"
              onPress={() => handleOpenGoogleMaps(true)}
              style={styles.gmapsMiniBtn}
            >
              <Ionicons name="map-outline" size={16} color="#0066E8" />
              <Text style={styles.gmapsMiniText}>Maps</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Exit Navigation"
              onPress={() => setIsNavigating(false)}
              style={styles.exitNavBtn}
            >
              <Text style={styles.exitNavText}>Exit</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.bottomSheet}>
            {loading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#0066E8" />
                <Text style={styles.loadingText}>
                  Checking flood-avoiding route around {activeFloodCount} Danger zone(s)...
                </Text>
              </View>
            ) : routeFound && routeResult ? (
              <>
                <View style={styles.sheetTopRow}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.etaLine}>
                      <Text style={styles.etaBig}>
                        {formatDuration(routeResult.duration_seconds)}
                      </Text>
                      <Text style={styles.distBig}>
                        ({formatDistance(routeResult.distance_meters)})
                      </Text>
                    </View>
                    <Text style={styles.routeMetaLine} numberOfLines={2}>
                      Evaluated all {routeResult.avoided_incident_count} active incident(s)
                      {routeResult.corridor_avoided_incidents?.length
                        ? ` · Skipped: ${routeResult.corridor_avoided_incidents
                            .slice(0, 2)
                            .map((i) => i.title.split(' ').slice(0, 3).join(' '))
                            .join(', ')}`
                        : ' · Clear of 150 m Danger zones'}
                    </Text>
                  </View>
                  {steps.length > 0 ? (
                    <TouchableOpacity
                      accessibilityRole="button"
                      onPress={() => setShowAllSteps((v) => !v)}
                      style={styles.stepsChip}
                    >
                      <Ionicons name="list-outline" size={14} color="#0066E8" />
                      <Text style={styles.stepsChipText}>
                        {showAllSteps ? 'Hide' : 'Steps'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                {showAllSteps && steps.length > 0 ? (
                  <ScrollView style={styles.stepsList} nestedScrollEnabled>
                    {steps.slice(0, 8).map((st, idx) => (
                      <View key={`${idx}-${st.instruction}`} style={styles.stepItem}>
                        <Ionicons name={maneuverIcon(st.instruction)} size={14} color="#0F766E" />
                        <Text style={styles.stepText} numberOfLines={2}>
                          {st.instruction}
                        </Text>
                        <Text style={styles.stepDist}>{formatDistance(st.distanceMeters)}</Text>
                      </View>
                    ))}
                  </ScrollView>
                ) : null}

                <View style={styles.cautionStrip}>
                  <Ionicons name="information-circle-outline" size={15} color="#0066E8" />
                  <Text style={styles.cautionText}>{ROUTE_CAUTION_LABEL}</Text>
                </View>

                <View style={styles.sheetActionRow}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => {
                      setActiveStepIdx(0);
                      setIsNavigating(true);
                    }}
                    style={[styles.sheetBtn, styles.startNavBtn]}
                    activeOpacity={0.88}
                  >
                    <Ionicons name="navigate" size={16} color="#FFFFFF" />
                    <Text style={styles.startNavBtnText}>Start</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => handleOpenGoogleMaps(true)}
                    style={[styles.sheetBtn, styles.gmapsBtn]}
                    activeOpacity={0.88}
                  >
                    <Ionicons name="open-outline" size={16} color="#0F172A" />
                    <Text style={styles.gmapsBtnText}>Google Maps</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <View style={styles.sheetTopRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.destSummaryTitle} numberOfLines={1}>
                      {destination.label}
                    </Text>
                    <Text style={styles.routeWarnSub} numberOfLines={2}>
                      {bypassPlan?.originOrDestInsideFlood
                        ? 'Start or destination is inside a reported ~150 m flood ring. Do not enter flooded roads.'
                        : requestError ||
                          routeResult?.disclaimer ||
                          'In-app polygon router unavailable. Launch Google Maps to navigate around flood areas.'}
                    </Text>
                  </View>
                </View>

                {(routeResult?.blocking_incidents?.length ||
                (bypassPlan && bypassPlan.hazardsAlongDirectPath.length > 0)) ? (
                  <View style={styles.hazardStrip}>
                    <Ionicons name="warning" size={15} color="#DC2626" />
                    <Text style={styles.hazardStripText} numberOfLines={2}>
                      Active incident(s) on corridor:{' '}
                      {(routeResult?.blocking_incidents?.length
                        ? routeResult.blocking_incidents.map((h) => h.title)
                        : bypassPlan?.hazardsAlongDirectPath.map((h) => h.title) ?? []
                      )
                        .slice(0, 2)
                        .join(', ')}
                      {bypassPlan?.bypassWaypoints.length
                        ? ` · ${bypassPlan.bypassWaypoints.length} detour waypoint(s) added`
                        : ''}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.cautionStrip}>
                    <Ionicons name="shield-checkmark-outline" size={15} color="#0066E8" />
                    <Text style={styles.cautionText}>
                      No flood incident lies on the direct corridor, or {ROUTE_CAUTION_LABEL}
                    </Text>
                  </View>
                )}

                <View style={styles.sheetActionRow}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => handleOpenGoogleMaps(false)}
                    style={[styles.sheetBtn, styles.gmapsPrimaryBtn]}
                    activeOpacity={0.88}
                  >
                    <Ionicons name="navigate" size={16} color="#FFFFFF" />
                    <Text style={styles.startNavBtnText}>
                      {bypassPlan?.bypassWaypoints.length
                        ? 'Open in Google Maps (Skip Flood)'
                        : 'Open in Google Maps'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Retry alternate route"
                    onPress={() => void runAlternateRouteCheck(start, destination)}
                    style={styles.retryIconBtn}
                  >
                    <Ionicons name="refresh" size={18} color="#0066E8" />
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#ECEFF4',
  },
  topFloatingWrap: {
    position: 'absolute',
    top: 10,
    left: 12,
    right: 12,
    zIndex: 20,
  },
  plannerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 12,
    borderWidth: 1,
    borderColor: '#DCE6F5',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 6,
    gap: 9,
  },
  plannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  backIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  plannerTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  dangerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  dangerDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#DC2626',
  },
  dangerBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#B91C1C',
  },
  inputsStack: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  railCol: {
    width: 18,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
  },
  railStartDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#0066E8',
    borderWidth: 2,
    borderColor: '#BFDBFE',
  },
  railDash: {
    width: 2,
    flex: 1,
    marginVertical: 3,
    backgroundColor: '#CBD5E1',
  },
  fromField: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 8,
    gap: 8,
  },
  fromText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  tapHintText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0066E8',
  },
  toInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 3,
    gap: 6,
  },
  toInputFocused: {
    borderColor: '#0066E8',
    backgroundColor: '#FFFFFF',
  },
  toInput: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
    paddingVertical: 6,
  },
  clearBtn: {
    padding: 2,
  },
  suggestionsDropdown: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DCE6F5',
    marginTop: 2,
    overflow: 'hidden',
  },
  suggestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  suggestIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  suggestSub: {
    fontSize: 11.5,
    color: '#64748B',
  },
  suggestDist: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  emptySuggestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  emptySuggestText: {
    flex: 1,
    fontSize: 12,
    color: '#475569',
    fontWeight: '500',
  },
  navBannerCard: {
    backgroundColor: '#0F766E',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 7,
    gap: 8,
  },
  navBannerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  navArrowBox: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navDistText: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  navInstructionText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ECFEFF',
    marginTop: 1,
  },
  navStreetText: {
    fontSize: 12,
    color: '#CCFBF1',
    marginTop: 1,
  },
  navStepControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  navAvoidBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  navAvoidText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#CCFBF1',
  },
  navPagerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  navStepBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navStepCounter: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  bottomWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 14,
    zIndex: 20,
  },
  idleHintSheet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#DCE6F5',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 5,
  },
  idleHintText: {
    flex: 1,
    fontSize: 12.5,
    color: '#334155',
    fontWeight: '600',
    lineHeight: 17,
  },
  bottomSheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#DCE6F5',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 8,
    gap: 10,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  loadingText: {
    flex: 1,
    fontSize: 13,
    color: '#334155',
    fontWeight: '600',
  },
  sheetTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  etaLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  etaBig: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F766E',
  },
  distBig: {
    fontSize: 15,
    fontWeight: '700',
    color: '#475569',
  },
  routeMetaLine: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
    marginTop: 2,
  },
  stepsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  stepsChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0066E8',
  },
  stepsList: {
    maxHeight: 118,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 6,
  },
  stepItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  stepText: {
    flex: 1,
    fontSize: 12,
    color: '#1E293B',
    fontWeight: '600',
  },
  stepDist: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  cautionStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#EFF6FF',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  cautionText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '600',
    color: '#1E3A8A',
  },
  hazardStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  hazardStripText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#991B1B',
  },
  destSummaryTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  routeWarnSub: {
    fontSize: 12,
    color: '#475569',
    marginTop: 2,
    lineHeight: 17,
  },
  sheetActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sheetBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 999,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  startNavBtn: {
    backgroundColor: '#0F766E',
  },
  startNavBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  gmapsBtn: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  gmapsBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  gmapsPrimaryBtn: {
    backgroundColor: '#0066E8',
  },
  retryIconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeNavBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#DCE6F5',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 7,
  },
  navEtaBig: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F766E',
  },
  navEtaSub: {
    fontSize: 11.5,
    color: '#475569',
    fontWeight: '600',
  },
  gmapsMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  gmapsMiniText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0066E8',
  },
  exitNavBtn: {
    backgroundColor: '#DC2626',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  exitNavText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
