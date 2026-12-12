import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getExpoMapsRuntime } from '../utils/expoMapsRuntime';
import { useNativeMapPinIcons } from '../utils/expoImageRuntime';
import { getIncidentSymbolSpec } from '../utils/incidentSymbols';
import {
  computeIncidentsFocusTarget,
  USER_STREET_ZOOM,
  type CameraTarget,
  type ViewportSize,
} from '../utils/mapFocus';
import type { CitizenFloodMapProps } from './CitizenFloodMap.types';

export function CitizenFloodMap({
  incidents = [],
  wards = [],
  hotspots = [],
  userLocation,
  selectedIncidentId,
  showVerified = true,
  showUnverified = true,
  showHistorical = false,
  rainfallMmHr = 0,
  onZoomIn,
  onZoomOut,
  onSelectIncident,
  onSelectMapCoords,
  onMapTouchStateChange,
  pinOverride,
  focusWard,
  searchFocusWard,
  height = 205,
  fillParent = false,
  hideTopBadge = false,
  controlsBottomOffset = 10,
  fallback,
}: CitizenFloodMapProps) {
  const expoMaps = useMemo(() => getExpoMapsRuntime(), []);
  const pinIcons = useNativeMapPinIcons();
  const mapRef = useRef<any>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [focusMode, setFocusMode] = useState<'auto' | 'user' | 'incidents'>('auto');

  const visibleIncidents = useMemo(
    () =>
      incidents.filter((inc) => {
        const isUnv = inc.status === 'unverified' || inc.status === 'acknowledged';
        if (isUnv && !showUnverified) return false;
        if (!isUnv && !showVerified) return false;
        return Number.isFinite(inc.lat) && Number.isFinite(inc.lng);
      }),
    [incidents, showVerified, showUnverified],
  );

  const selectedInc = useMemo(
    () => visibleIncidents.find((i) => i.id === selectedIncidentId),
    [visibleIncidents, selectedIncidentId],
  );

  const hasValidUser =
    Boolean(userLocation) &&
    Number.isFinite(userLocation?.lat) &&
    Number.isFinite(userLocation?.lng);

  const fallbackCenter = useMemo(
    () =>
      focusWard?.centerLat != null && focusWard?.centerLng != null
        ? { lat: focusWard.centerLat, lng: focusWard.centerLng }
        : { lat: 12.9352, lng: 77.6245 },
    [focusWard?.centerLat, focusWard?.centerLng],
  );

  const computeInitialCamera = (): CameraTarget => {
    if (pinOverride?.lat != null && pinOverride?.lng != null) {
      return { lat: pinOverride.lat, lng: pinOverride.lng, zoom: 15.8 };
    }
    if (selectedInc) {
      return { lat: selectedInc.lat, lng: selectedInc.lng, zoom: 15.8 };
    }
    if (searchFocusWard?.centerLat != null && searchFocusWard?.centerLng != null) {
      return { lat: searchFocusWard.centerLat, lng: searchFocusWard.centerLng, zoom: 14.2 };
    }
    if (hasValidUser && userLocation) {
      return { lat: userLocation.lat, lng: userLocation.lng, zoom: USER_STREET_ZOOM };
    }
    if (focusWard?.centerLat != null && focusWard?.centerLng != null) {
      return { lat: focusWard.centerLat, lng: focusWard.centerLng, zoom: 13.4 };
    }
    return { lat: 12.9352, lng: 77.6245, zoom: 12.6 };
  };

  const initialCameraRef = useRef<{
    coordinates: { latitude: number; longitude: number };
    zoom: number;
  } | null>(null);
  const liveCameraRef = useRef<CameraTarget>(computeInitialCamera());
  if (!initialCameraRef.current) {
    initialCameraRef.current = {
      coordinates: {
        latitude: liveCameraRef.current.lat,
        longitude: liveCameraRef.current.lng,
      },
      zoom: liveCameraRef.current.zoom,
    };
  }

  const viewportSizeRef = useRef<ViewportSize>({ width: 360, height: fillParent ? 620 : height });
  const programmaticUntilRef = useRef<number>(0);
  const hasAutoFocusedUserRef = useRef<boolean>(
    Boolean(hasValidUser && !pinOverride && !selectedInc),
  );
  const prevSelectedIdRef = useRef<string | undefined>(selectedInc?.id);
  const prevSearchWardIdRef = useRef<string | undefined>(searchFocusWard?.id);
  const prevPinKeyRef = useRef<string | undefined>(
    pinOverride?.lat != null && pinOverride?.lng != null
      ? `${pinOverride.lat},${pinOverride.lng}`
      : undefined,
  );

  const applyProgrammaticCamera = useCallback(
    (next: CameraTarget, durationMs = 340) => {
      liveCameraRef.current = next;
      programmaticUntilRef.current = Date.now() + durationMs + 120;
      if (!expoMaps || !mapLoaded) return;
      Promise.resolve(
        mapRef.current?.setCameraPosition?.({
          coordinates: { latitude: next.lat, longitude: next.lng },
          zoom: next.zoom,
          duration: durationMs,
        }),
      ).catch(() => {
        // Ignore transient camera update rejections before GoogleMap initialization
      });
    },
    [expoMaps, mapLoaded],
  );

  // Ensure initial/pending target lands cleanly as soon as NativeMapView finishes loading
  useEffect(() => {
    if (!expoMaps || !mapLoaded) return;
    applyProgrammaticCamera(liveCameraRef.current, 0);
  }, [expoMaps, mapLoaded, applyProgrammaticCamera]);

  // Center once on user's live GPS when location resolves after mount
  useEffect(() => {
    if (!hasValidUser || !userLocation) return;
    if (hasAutoFocusedUserRef.current || pinOverride || selectedInc || focusMode === 'incidents') {
      return;
    }
    hasAutoFocusedUserRef.current = true;
    applyProgrammaticCamera(
      { lat: userLocation.lat, lng: userLocation.lng, zoom: USER_STREET_ZOOM },
      360,
    );
  }, [hasValidUser, userLocation, pinOverride, selectedInc, focusMode, applyProgrammaticCamera]);

  // Focus incident only when selectedIncidentId changes to a new incident
  useEffect(() => {
    const nextId = selectedInc?.id;
    if (nextId === prevSelectedIdRef.current) return;
    prevSelectedIdRef.current = nextId;
    if (!selectedInc || pinOverride) return;
    setFocusMode('auto');
    applyProgrammaticCamera(
      { lat: selectedInc.lat, lng: selectedInc.lng, zoom: 15.8 },
      350,
    );
  }, [selectedInc, pinOverride, applyProgrammaticCamera]);

  // Focus ward only when active search match changes
  useEffect(() => {
    const nextWardId = searchFocusWard?.id;
    if (nextWardId === prevSearchWardIdRef.current) return;
    prevSearchWardIdRef.current = nextWardId;
    if (!searchFocusWard || pinOverride) return;
    setFocusMode('auto');
    applyProgrammaticCamera(
      { lat: searchFocusWard.centerLat, lng: searchFocusWard.centerLng, zoom: 14.2 },
      350,
    );
  }, [searchFocusWard, pinOverride, applyProgrammaticCamera]);

  // Keep report location picker pin in view while preserving user's zoom if already zoomed in
  useEffect(() => {
    const nextKey =
      pinOverride?.lat != null && pinOverride?.lng != null
        ? `${pinOverride.lat},${pinOverride.lng}`
        : undefined;
    if (nextKey === prevPinKeyRef.current) return;
    prevPinKeyRef.current = nextKey;
    if (!pinOverride || pinOverride.lat == null || pinOverride.lng == null) return;
    applyProgrammaticCamera(
      {
        lat: pinOverride.lat,
        lng: pinOverride.lng,
        zoom: Math.max(15.4, liveCameraRef.current.zoom),
      },
      260,
    );
  }, [pinOverride, applyProgrammaticCamera]);

  const handleFocusMe = () => {
    if (!hasValidUser || !userLocation) return;
    hasAutoFocusedUserRef.current = true;
    setFocusMode('user');
    applyProgrammaticCamera(
      { lat: userLocation.lat, lng: userLocation.lng, zoom: USER_STREET_ZOOM },
      360,
    );
  };

  const handleFocusIncidents = () => {
    if (visibleIncidents.length === 0) return;
    setFocusMode('incidents');
    const result = computeIncidentsFocusTarget({
      incidents: visibleIncidents,
      userLocation: hasValidUser ? userLocation : null,
      fallbackCenter,
      viewport: viewportSizeRef.current,
      tileSize: 256,
    });
    if (result) {
      applyProgrammaticCamera(result.target, 400);
    }
  };

  const handleStepZoom = (delta: number) => {
    const current = liveCameraRef.current;
    const nextZoom = Math.min(19.5, Math.max(4.0, +(current.zoom + delta).toFixed(2)));
    applyProgrammaticCamera(
      { lat: current.lat, lng: current.lng, zoom: nextZoom },
      220,
    );
  };

  if (!expoMaps) {
    return <>{fallback ?? null}</>;
  }

  const NativeMapView =
    Platform.OS === 'ios' ? expoMaps.AppleMaps.View : expoMaps.GoogleMaps.View;

  const incidentMarkers = pinOverride
    ? [
        {
          id: 'report-pin',
          coordinates: {
            latitude: pinOverride.lat ?? fallbackCenter.lat,
            longitude: pinOverride.lng ?? fallbackCenter.lng,
          },
          title: pinOverride.label || 'Selected Report Location',
          ...(Platform.OS === 'ios'
            ? { systemImage: 'mappin.circle.fill', tintColor: '#0066E8' }
            : {
                snippet: 'Selected flood report point',
                anchor: { x: 0.5, y: 0.5 },
                ...(pinIcons.report_pin ? { icon: pinIcons.report_pin } : {}),
              }),
        },
      ]
    : visibleIncidents.map((inc) => {
        const spec = getIncidentSymbolSpec(inc);
        const isUnv = inc.status === 'unverified' || inc.status === 'acknowledged';
        const iconRef = pinIcons[spec.kind];
        return {
          id: inc.id,
          coordinates: { latitude: inc.lat, longitude: inc.lng },
          title: `${spec.shortLabel}: ${inc.title}`,
          ...(Platform.OS === 'ios'
            ? {
                systemImage: spec.appleSystemImage,
                tintColor:
                  inc.severity === 'critical' || inc.severity === 'high'
                    ? '#DC2626'
                    : spec.color,
              }
            : {
                snippet: `${inc.wardName.split('/')[0].trim()} · ${inc.severity.toUpperCase()}${isUnv ? ' · Pending' : ''}`,
                showCallout: false,
                anchor: { x: 0.5, y: 0.5 },
                zIndex: inc.id === selectedIncidentId ? 10 : inc.severity === 'critical' ? 5 : 2,
                ...(iconRef ? { icon: iconRef } : {}),
              }),
        };
      });

  const markers = [
    ...incidentMarkers,
    ...(hasValidUser
      ? [
          {
            id: 'my-location-pin',
            coordinates: {
              latitude: userLocation!.lat,
              longitude: userLocation!.lng,
            },
            title: 'Your Location',
            ...(Platform.OS === 'ios'
              ? { systemImage: 'location.circle.fill', tintColor: '#0066E8' }
              : {
                  snippet:
                    userLocation?.label ||
                    (userLocation?.accuracyMeters
                      ? `Live GPS (±${Math.round(userLocation.accuracyMeters)}m)`
                      : 'Live GPS Position'),
                  showCallout: false,
                  anchor: { x: 0.5, y: 0.5 },
                  zIndex: 12,
                  ...(pinIcons.user_location ? { icon: pinIcons.user_location } : {}),
                }),
          },
        ]
      : []),
  ];

  const circles = [
    ...(hasValidUser
      ? [
          {
            id: 'my-location-accuracy-ring',
            center: {
              latitude: userLocation!.lat,
              longitude: userLocation!.lng,
            },
            radius: Math.max(45, Math.min(240, userLocation?.accuracyMeters ?? 85)),
            color: 'rgba(0, 102, 232, 0.14)',
            lineColor: '#0066E8',
            lineWidth: 2,
          },
        ]
      : []),
    ...(pinOverride
      ? [
          {
            id: 'pin-radius',
            center: {
              latitude: pinOverride.lat ?? fallbackCenter.lat,
              longitude: pinOverride.lng ?? fallbackCenter.lng,
            },
            radius: 110,
            color: 'rgba(0, 102, 232, 0.16)',
            lineColor: '#0066E8',
            lineWidth: 2,
          },
        ]
      : visibleIncidents.map((inc) => {
          const isHigh = inc.severity === 'critical' || inc.severity === 'high';
          return {
            id: `zone-${inc.id}`,
            center: { latitude: inc.lat, longitude: inc.lng },
            radius: isHigh ? 160 : 110,
            color: isHigh ? 'rgba(220, 38, 38, 0.18)' : 'rgba(217, 119, 6, 0.15)',
            lineColor: isHigh ? '#DC2626' : '#D97706',
            lineWidth: 2,
          };
        })),
    ...(showHistorical
      ? hotspots
          .map((h) => {
            const w = wards.find((item) => item.id === h.wardId);
            if (!w) return null;
            const elevatedByRain = rainfallMmHr >= 2.5;
            return {
              id: `hist-${h.id}`,
              center: { latitude: w.centerLat, longitude: w.centerLng },
              radius: elevatedByRain ? 310 : 240,
              color: elevatedByRain ? 'rgba(234, 88, 12, 0.24)' : 'rgba(234, 88, 12, 0.10)',
              lineColor: '#EA580C',
              lineWidth: elevatedByRain ? 2.2 : 1.4,
            };
          })
          .filter(Boolean)
      : []),
  ];

  const meActive = focusMode === 'user' || (focusMode === 'auto' && !selectedInc && hasValidUser);
  const incidentsActive = focusMode === 'incidents';

  return (
    <View
      style={[styles.wrap, fillParent ? { flex: 1, height: '100%' } : { height }]}
      onLayout={(e) => {
        const { width, height: h } = e.nativeEvent.layout;
        if (width > 0 && h > 0) {
          viewportSizeRef.current = { width, height: h };
        }
      }}
      onTouchStart={() => {
        programmaticUntilRef.current = 0;
        onMapTouchStateChange?.(true);
      }}
      onTouchEnd={() => onMapTouchStateChange?.(false)}
      onTouchCancel={() => onMapTouchStateChange?.(false)}
    >
      <NativeMapView
        ref={mapRef}
        style={styles.map}
        colorScheme={
          Platform.OS === 'android'
            ? expoMaps.GoogleMaps.MapColorScheme.LIGHT
            : expoMaps.AppleMaps.MapColorScheme.LIGHT
        }
        cameraPosition={initialCameraRef.current}
        markers={markers}
        circles={circles}
        onMapLoaded={() => setMapLoaded(true)}
        onCameraMove={(evt: {
          coordinates?: { latitude?: number; longitude?: number };
          zoom?: number;
        }) => {
          if (Date.now() < programmaticUntilRef.current) return;
          const lat = evt?.coordinates?.latitude;
          const lng = evt?.coordinates?.longitude;
          const z = evt?.zoom;
          if (
            typeof lat === 'number' &&
            typeof lng === 'number' &&
            Number.isFinite(lat) &&
            Number.isFinite(lng)
          ) {
            liveCameraRef.current = {
              lat,
              lng,
              zoom:
                typeof z === 'number' && Number.isFinite(z)
                  ? z
                  : liveCameraRef.current.zoom,
            };
          }
        }}
        onMarkerClick={(marker: { id?: string }) => {
          if (
            marker?.id &&
            marker.id !== 'report-pin' &&
            marker.id !== 'my-location-pin' &&
            onSelectIncident
          ) {
            const clicked = visibleIncidents.find((i) => i.id === marker.id);
            setFocusMode('auto');
            prevSelectedIdRef.current = marker.id;
            if (clicked) {
              applyProgrammaticCamera(
                {
                  lat: clicked.lat,
                  lng: clicked.lng,
                  zoom: Math.max(liveCameraRef.current.zoom, 15.8),
                },
                350,
              );
            }
            onSelectIncident(marker.id);
          }
        }}
        onMapClick={(event: { coordinates?: { latitude?: number; longitude?: number } }) => {
          const lat = event?.coordinates?.latitude;
          const lng = event?.coordinates?.longitude;
          if (typeof lat === 'number' && typeof lng === 'number' && onSelectMapCoords) {
            onSelectMapCoords({ lat, lng });
          }
        }}
        onCircleClick={(event: { clickCoordinates?: { latitude?: number; longitude?: number } }) => {
          const lat = event?.clickCoordinates?.latitude;
          const lng = event?.clickCoordinates?.longitude;
          if (typeof lat === 'number' && typeof lng === 'number' && onSelectMapCoords) {
            onSelectMapCoords({ lat, lng });
          }
        }}
        {...(Platform.OS === 'android'
          ? {
              onMapLongClick: (event: { coordinates?: { latitude?: number; longitude?: number } }) => {
                const lat = event?.coordinates?.latitude;
                const lng = event?.coordinates?.longitude;
                if (typeof lat === 'number' && typeof lng === 'number' && onSelectMapCoords) {
                  onSelectMapCoords({ lat, lng });
                }
              },
              onPOIClick: (event: { name?: string; coordinates?: { latitude?: number; longitude?: number } }) => {
                const lat = event?.coordinates?.latitude;
                const lng = event?.coordinates?.longitude;
                if (typeof lat === 'number' && typeof lng === 'number' && onSelectMapCoords) {
                  onSelectMapCoords({ lat, lng });
                }
              },
            }
          : {})}
        uiSettings={{
          compassEnabled: false,
          myLocationButtonEnabled: false,
          ...(Platform.OS === 'android'
            ? {
                zoomControlsEnabled: false,
                mapToolbarEnabled: false,
                scrollGesturesEnabled: true,
                zoomGesturesEnabled: true,
                scrollGesturesEnabledDuringRotateOrZoom: true,
              }
            : {}),
        }}
        properties={{
          isMyLocationEnabled: false,
          ...(Platform.OS === 'android'
            ? { mapType: expoMaps.GoogleMaps.MapType.NORMAL }
            : { mapType: expoMaps.AppleMaps.MapType.STANDARD }),
        }}
      />

      {!hideTopBadge && (
        <View style={styles.tagPill}>
          <Text style={styles.tagText}>
            {hasValidUser ? 'Live GPS · Incidents' : 'Expo Maps · Bengaluru'}
          </Text>
        </View>
      )}

      {/* Quick Focus Chips: My Location & Incidents */}
      {(hasValidUser || visibleIncidents.length > 0) && !pinOverride && (
        <View style={[styles.quickFocusRow, { bottom: controlsBottomOffset }]}>
          {hasValidUser && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Center map on my location"
              onPress={handleFocusMe}
              style={[styles.focusBtn, meActive && styles.focusBtnActive]}
            >
              <Ionicons
                name="navigate"
                size={13}
                color={meActive ? '#FFFFFF' : '#0066E8'}
              />
              <Text
                style={[styles.focusBtnText, meActive && styles.focusBtnTextActive]}
              >
                Me
              </Text>
            </TouchableOpacity>
          )}
          {visibleIncidents.length > 0 && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Center map on nearest incidents"
              onPress={handleFocusIncidents}
              style={[styles.focusBtn, incidentsActive && styles.focusBtnActive]}
            >
              <Ionicons
                name="water"
                size={13}
                color={incidentsActive ? '#FFFFFF' : '#0284C7'}
              />
              <Text
                style={[styles.focusBtnText, incidentsActive && styles.focusBtnTextActive]}
              >
                Incidents
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {(onZoomIn || onZoomOut) && (
        <View style={[styles.zoomStack, { bottom: controlsBottomOffset }]}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Zoom in map"
            onPress={() => handleStepZoom(0.9)}
            style={[styles.zoomBtn, styles.zoomDivider]}
          >
            <Ionicons name="add" size={18} color="#0B2C66" />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Zoom out map"
            onPress={() => handleStepZoom(-0.9)}
            style={styles.zoomBtn}
          >
            <Ionicons name="remove" size={18} color="#0B2C66" />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'relative',
    width: '100%',
    backgroundColor: '#ECEFF4',
    overflow: 'hidden',
  },
  map: {
    flex: 1,
  },
  tagPill: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  tagText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  quickFocusRow: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    flexDirection: 'row',
    gap: 6,
  },
  focusBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  focusBtnActive: {
    backgroundColor: '#0066E8',
    borderColor: '#0066E8',
  },
  focusBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0F172A',
  },
  focusBtnTextActive: {
    color: '#FFFFFF',
  },
  zoomStack: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
  },
  zoomBtn: {
    width: 34,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
});
